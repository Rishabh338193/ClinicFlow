import prisma from "../config/db.js";
import { clinicalDb, unavailable } from "../config/mongo.js";
import AppError from "../utils/AppError.js";

const forbidden = () =>
  new AppError("Clinical record access denied", 403, "FORBIDDEN");
const conflict = () =>
  new AppError(
    "Record changed. Reload the latest version before continuing.",
    409,
    "VERSION_CONFLICT",
  );

async function authorizeRecord(actor, appointmentId, write) {
  const patient = actor.role === "PATIENT";
  if ((patient && write) || (!patient && actor.role !== "DOCTOR"))
    throw forbidden();
  const row = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      patientId: true,
      doctorId: true,
      clinicId: true,
      status: true,
      clinic: { select: { isActive: true } },
      doctor: { select: { userId: true, clinicId: true, isActive: true } },
    },
  });
  if (!row)
    throw new AppError("Appointment not found", 404, "APPOINTMENT_NOT_FOUND");
  const { doctor, doctorId, patientId, clinicId } = row;
  if (doctor.clinicId !== clinicId) throw forbidden();
  if (patient) {
    if (actor.id !== patientId) throw forbidden();
  } else {
    if (actor.id !== doctor.userId || !doctor.isActive || !row.clinic.isActive)
      throw forbidden();
    const member = await prisma.clinicMembership.findFirst({
      where: { userId: actor.id, clinicId, role: "DOCTOR", isActive: true },
      select: { id: true },
    });
    if (!member) throw forbidden();
  }
  if (!["IN_PROGRESS", "COMPLETED"].includes(row.status)) {
    throw new AppError(
      "Consultation has not started",
      409,
      "CONSULTATION_NOT_STARTED",
    );
  }
  return { appointmentId, doctorId, patientId, clinicId };
}

function visible(record, patient) {
  if (!record) return null;
  const versions = [...record.history, record.current];
  if (!patient) {
    const project = ({
      actorId: _actorId,
      operationId: _operationId,
      ...fields
    }) => fields;
    return { ...project(record.current), history: record.history.map(project) };
  }
  const final = versions.findLast((v) => v.status === "FINALIZED");
  if (!final) return null;
  const {
    version,
    at,
    status,
    medicines,
    chiefComplaint,
    diagnosis,
    followUp,
  } = final;
  return medicines
    ? { version, at, status, medicines }
    : { version, at, status, chiefComplaint, diagnosis, followUp };
}

// The revision and its event source are one atomic document write. Repair
// missing audit entries after an interruption before returning the record.
async function reconcile(AuditLog, doc, resourceType) {
  if (!doc) return;
  const existing = await AuditLog.distinct("version", {
    resourceId: doc._id,
    action: { $ne: "read" },
  });
  const missing = [...doc.history, doc.current].filter(
    (v) => !existing.includes(v.version),
  );
  for (const v of missing) {
    const event = {
      actorId: v.actorId,
      resourceType,
      resourceId: doc._id,
      clinicId: doc.clinicId,
      action: v.action,
      timestamp: v.at,
      version: v.version,
    };
    await AuditLog.updateOne(
      { resourceId: doc._id, version: v.version, action: v.action },
      { $setOnInsert: event },
      { upsert: true },
    );
  }
}
async function save(Model, record, refs, actor, input) {
  const { version, action, operationId, fields } = input;
  const previous = record?.current;
  const versions = record ? [...record.history, previous] : [];
  const replay = versions.find((v) => v.operationId === operationId);
  if (replay) {
    if (
      replay.version !== version + 1 ||
      replay.action !== action ||
      Object.entries(fields ?? {}).some(
        ([key, value]) => JSON.stringify(replay[key]) !== JSON.stringify(value),
      )
    )
      throw conflict();
    return record;
  }
  if (version !== (previous?.version ?? 0)) throw conflict();
  if (!previous && action !== "save") throw conflict();
  if ((previous?.status === "FINALIZED") !== (action === "revise")) {
    throw new AppError(
      "Start a revision before editing a finalized document.",
      409,
      "REVISION_REQUIRED",
    );
  }
  if (versions.length >= 100)
    throw new AppError(
      "Document revision limit reached",
      409,
      "REVISION_LIMIT",
    );
  const current = {
    ...(fields ?? previous),
    version: version + 1,
    operationId,
    actorId: actor.id,
    action,
    at: new Date(),
    status: action === "finalize" ? "FINALIZED" : "DRAFT",
  };
  if (!previous) return (await Model.create({ ...refs, current })).toObject();
  const updated = await Model.findOneAndUpdate(
    { ...refs, _id: record._id, "current.version": version },
    { $set: { current }, $push: { history: previous } },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!updated) throw conflict();
  return updated;
}

export async function clinicalRecord(actor, appointmentId, input) {
  const refs = await authorizeRecord(actor, appointmentId, !!input);
  try {
    const { ConsultationNote, Prescription, AuditLog } = await clinicalDb();
    let note = await ConsultationNote.findOne(refs).lean();
    if (input?.document === "note")
      note = await save(ConsultationNote, note, refs, actor, input);
    await reconcile(AuditLog, note, "ConsultationNote");
    const rxRefs = note && { ...refs, consultationId: note._id };
    let prescription = note ? await Prescription.findOne(rxRefs).lean() : null;
    if (input?.document === "prescription") {
      if (!note)
        throw new AppError(
          "Save a consultation draft first.",
          409,
          "NOTE_REQUIRED",
        );
      if (input.action === "finalize" && note.current.status !== "FINALIZED")
        throw new AppError(
          "Finalize the consultation first.",
          409,
          "FINAL_NOTE_REQUIRED",
        );
      prescription = await save(
        Prescription,
        prescription,
        rxRefs,
        actor,
        input,
      );
    }
    await reconcile(AuditLog, prescription, "Prescription");
    const patient = actor.role === "PATIENT";
    const result = {
      note: visible(note, patient),
      prescription: visible(prescription, patient),
    };
    if (!input) {
      for (const [key, doc, resourceType] of [
        ["note", note, "ConsultationNote"],
        ["prescription", prescription, "Prescription"],
      ]) {
        if (result[key])
          await AuditLog.create({
            actorId: actor.id,
            clinicId: refs.clinicId,
            resourceId: doc._id,
            resourceType,
            timestamp: new Date(),
            action: "read",
            version: result[key].version,
          });
      }
    }
    return result;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error.code === 11000) throw conflict();
    throw unavailable();
  }
}
