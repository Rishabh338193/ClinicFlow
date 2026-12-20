import { Schema } from "mongoose";

const uuid = {
  type: String,
  required: true,
  match: /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
};
const refs = {
  appointmentId: { ...uuid, unique: true, immutable: true },
  patientId: { ...uuid, immutable: true },
  doctorId: { ...uuid, immutable: true },
  clinicId: { ...uuid, immutable: true },
};
const text = (maxlength, required = false) => ({
  type: String,
  trim: true,
  maxlength,
  required,
});
const medicine = new Schema(
  {
    name: text(120, true),
    dosage: text(100, true),
    frequency: text(100, true),
    duration: text(100, true),
    instructions: text(300),
  },
  { _id: false, strict: "throw" },
);
const noteFields = {
  chiefComplaint: text(500, true),
  symptoms: text(1500),
  observations: text(2000),
  diagnosis: text(1000),
  treatmentNotes: text(2000),
  followUp: text(1000),
};
const prescriptionFields = {
  medicines: {
    type: [medicine],
    required: true,
    validate: (v) => v.length > 0 && v.length <= 20,
  },
};
function record(fields, extra = {}) {
  const snapshot = new Schema(
    {
      version: { type: Number, min: 1, required: true },
      status: { type: String, enum: ["DRAFT", "FINALIZED"], required: true },
      actorId: uuid,
      operationId: uuid,
      action: {
        type: String,
        enum: ["save", "finalize", "revise"],
        required: true,
      },
      at: { type: Date, required: true },
      ...fields,
    },
    { _id: false, strict: "throw" },
  );
  const schema = new Schema(
    {
      ...refs,
      ...extra,
      current: { type: snapshot, required: true },
      history: [snapshot],
    },
    {
      timestamps: true,
      strict: "throw",
      optimisticConcurrency: true,
      bufferCommands: false,
    },
  );
  schema.index({ clinicId: 1, doctorId: 1, updatedAt: -1 });
  schema.index({ patientId: 1, "current.status": 1 });
  return schema;
}
const note = record(noteFields);
const prescription = record(prescriptionFields, {
  consultationId: {
    type: Schema.Types.ObjectId,
    ref: "ConsultationNote",
    immutable: true,
    required: true,
    unique: true,
  },
});
const audit = new Schema(
  {
    eventId: {type:String,unique:true,sparse:true},
    actorId: uuid,
    clinicId: uuid,
    resourceId: {
      type: Schema.Types.Mixed,
      required: true,
      validate(value) {
        return ["ConsultationNote", "Prescription"].includes(this.resourceType)
          ? value?._bsontype === "ObjectId"
          : typeof value === "string" && uuid.match.test(value);
      },
    },
    resourceType: {
      type: String,
      enum: [
        "ConsultationNote",
        "Prescription",
        "Clinic",
        "Doctor",
        "Membership",
        "Report",
        "Appointment",
      ],
      required: true,
    },
    action: {
      type: String,
      enum: [
        "save",
        "finalize",
        "revise",
        "read",
        "create",
        "update",
        "activate",
        "deactivate",
        "assign",
        "suspend",
        "restore",
        "hours",
        "export",
        "book",
        "reschedule",
        "cancel",
        "check-in",
        "start",
        "complete",
        "no-show",
      ],
      required: true,
    },
    timestamp: { type: Date, required: true },
    version: {
      type: Number,
      required: function () {
        return ["ConsultationNote", "Prescription"].includes(this.resourceType);
      },
      min: 1,
    },
  },
  { strict: "throw", versionKey: false, bufferCommands: false },
);
audit.index(
  { resourceId: 1, version: 1 },
  {
    unique: true,
    partialFilterExpression: {
      action: { $in: ["save", "finalize", "revise"] },
    },
  },
);
audit.index({ clinicId: 1, timestamp: -1 });
export function models(connection) {
  return {
    ConsultationNote: connection.model("ConsultationNote", note),
    Prescription: connection.model("Prescription", prescription),
    AuditLog: connection.model("AuditLog", audit),
  };
}
