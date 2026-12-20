import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import prisma from "../../src/config/db.js";
import {fixtureSession} from "../session.js";
import { localDateTimeToUtc } from "../../src/utils/timezone.js";

const testPrefix = `phaseb.test.${crypto.randomUUID().slice(0, 8)}`;

function makeEmail(label) {
  return `${testPrefix}.${label}@clinicflow.example`;
}

function futureMondayDateStr(weeksAhead = 2) {
  const now = new Date();
  const daysUntilMonday = ((1 - now.getUTCDay() + 7) % 7) || 7;
  const target = new Date(now.getTime() + (daysUntilMonday + 7 * weeksAhead) * 86400000);
  return target.toISOString().slice(0, 10);
}

describe("Phase B Integration Tests (Clinics, Doctors, Patients, Appointments & Double-Booking)", () => {
  const state = {
    clinicA: null,
    clinicB: null,
    superAdmin: null,
    adminA: null,
    adminB: null,
    receptionistA: null,
    receptionistB: null,
    doctorAUser: null,
    doctorA: null,
    doctorBUser: null,
    doctorB: null,
    patient1: null,
    patient2: null,
    tokens: {},
    mondayDate: futureMondayDateStr(2),
    tuesdayDate: null,
  };

  beforeAll(async () => {
    const mondayUtc = new Date(`${state.mondayDate}T00:00:00.000Z`);
    state.tuesdayDate = new Date(mondayUtc.getTime() + 86400000).toISOString().slice(0, 10);

    const passwordHash = await bcrypt.hash("TestPass123", 10);

    const createUser = (label, name, role) =>
      prisma.user.create({
        data: {
          name,
          email: makeEmail(label),
          passwordHash,
          role,
          isActive: true,
        },
      });

    state.superAdmin = await createUser("super", "Super Admin", "SUPER_ADMIN");
    state.adminA = await createUser("adminA", "Admin Clinic A", "CLINIC_ADMIN");
    state.adminB = await createUser("adminB", "Admin Clinic B", "CLINIC_ADMIN");
    state.receptionistA = await createUser("recA", "Receptionist A", "RECEPTIONIST");
    state.receptionistB = await createUser("recB", "Receptionist B", "RECEPTIONIST");
    state.patient1 = await createUser("pat1", "Patient One", "PATIENT");
    state.patient2 = await createUser("pat2", "Patient Two", "PATIENT");

    for (const [key, user] of [
      ["superAdmin", state.superAdmin],
      ["adminA", state.adminA],
      ["adminB", state.adminB],
      ["receptionistA", state.receptionistA],
      ["receptionistB", state.receptionistB],
      ["patient1", state.patient1],
      ["patient2", state.patient2],
    ]) {
      state.tokens[key] = await fixtureSession({ sub: user.id, role: user.role });
    }

    // Create Clinic A via SUPER_ADMIN API
    const clinicARes = await request(app)
      .post("/api/clinics")
      .set("Authorization", `Bearer ${state.tokens.superAdmin}`)
      .send({
        name: `${testPrefix} Clinic Alpha`,
        address: "101 Health Avenue, Bengaluru",
        timezone: "Asia/Kolkata",
      });
    expect(clinicARes.status).toBe(201);
    state.clinicA = clinicARes.body.data.clinic;

    // Create Clinic B via SUPER_ADMIN API
    const clinicBRes = await request(app)
      .post("/api/clinics")
      .set("Authorization", `Bearer ${state.tokens.superAdmin}`)
      .send({
        name: `${testPrefix} Clinic Beta`,
        address: "202 Wellness Road, Mumbai",
        timezone: "Asia/Kolkata",
      });
    expect(clinicBRes.status).toBe(201);
    state.clinicB = clinicBRes.body.data.clinic;

    // Assign admins and receptionists to their respective clinics
    await prisma.clinicMembership.createMany({
      data: [
        { userId: state.adminA.id, clinicId: state.clinicA.id, role: "CLINIC_ADMIN" },
        { userId: state.receptionistA.id, clinicId: state.clinicA.id, role: "RECEPTIONIST" },
        { userId: state.adminB.id, clinicId: state.clinicB.id, role: "CLINIC_ADMIN" },
        { userId: state.receptionistB.id, clinicId: state.clinicB.id, role: "RECEPTIONIST" },
      ],
    });

    // Create Doctor A in Clinic A via Clinic Admin A
    const docARes = await request(app)
      .post("/api/doctors")
      .set("Authorization", `Bearer ${state.tokens.adminA}`)
      .send({
        name: "Dr. Meera Iyer",
        email: makeEmail("docA"),
        password: "Password123",
        specialization: "Cardiology",
        consultationFee: 750,
        consultationDurationMinutes: 15,
      });
    expect(docARes.status).toBe(201);
    state.doctorA = docARes.body.data.doctor;
    state.tokens.doctorA = await fixtureSession({ sub: state.doctorA.userId, role: "DOCTOR" });

    // Create Doctor B in Clinic B via Clinic Admin B
    const docBRes = await request(app)
      .post("/api/doctors")
      .set("Authorization", `Bearer ${state.tokens.adminB}`)
      .send({
        name: "Dr. Kabir Singh",
        email: makeEmail("docB"),
        password: "Password123",
        specialization: "Orthopedics",
        consultationFee: 600,
        consultationDurationMinutes: 15,
      });
    expect(docBRes.status).toBe(201);
    state.doctorB = docBRes.body.data.doctor;
    state.tokens.doctorB = await fixtureSession({ sub: state.doctorB.userId, role: "DOCTOR" });

    // Set Doctor A availability: Monday (dayOfWeek 1) 09:00-12:00 IST
    const availRes = await request(app)
      .put(`/api/doctors/${state.doctorA.id}/availability`)
      .set("Authorization", `Bearer ${state.tokens.doctorA}`)
      .send({
        availabilities: [
          { dayOfWeek: 1, startTime: "09:00", endTime: "12:00", isActive: true },
        ],
      });
    expect(availRes.status).toBe(200);
  });

  it("resolves the signed-in doctor and rejects other roles and clinics", async () => {
    const mine = await request(app).get("/api/doctors/me").auth(state.tokens.doctorA, { type: "bearer" });
    expect(mine.body.data.doctor.id).toBe(state.doctorA.id);
    await request(app).get("/api/doctors/me").auth(state.tokens.patient1, { type: "bearer" }).expect(403);
    await request(app).get("/api/doctors/" + state.doctorA.id).auth(state.tokens.adminB, { type: "bearer" }).expect(403);
  });

  it("guards membership status and prevents global role conversion", async () => {
    const base = "/api/clinics/" + state.clinicA.id + "/staff";
    const staff = await request(app).get(base).auth(state.tokens.adminA, { type: "bearer" });
    const id = staff.body.data.staff.find(m => m.userId === state.receptionistA.id).id;
    const toggle = (token, isActive) => request(app).patch(base + "/" + id + "/status")
      .auth(token, { type: "bearer" }).send({ isActive });
    await toggle(state.tokens.adminB, false).expect(403);
    await toggle(state.tokens.receptionistA, false).expect(403);
    await request(app).post(base).auth(state.tokens.adminA, {type:"bearer"})
      .send({ userId: state.adminB.id, role: "RECEPTIONIST" }).expect(403);
    await toggle(state.tokens.adminA, false).expect(200);
    await request(app).get(base).auth(state.tokens.receptionistA, {type:"bearer"}).expect(403);
    await toggle(state.tokens.adminA, true).expect(200);
  });

  afterAll(async () => {
    const clinicIds = [state.clinicA?.id, state.clinicB?.id].filter(Boolean);
    if (clinicIds.length > 0) {
      await prisma.appointment.deleteMany({
        where: { clinicId: { in: clinicIds } },
      });
      await prisma.doctor.deleteMany({
        where: { clinicId: { in: clinicIds } },
      });
      await prisma.clinicMembership.deleteMany({
        where: { clinicId: { in: clinicIds } },
      });
      await prisma.clinic.deleteMany({
        where: { id: { in: clinicIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { email: { startsWith: testPrefix } },
    });
    await prisma.$disconnect();
  });

  it("blocks unauthorized doctor management and cross-clinic clinic/doctor operations", async () => {
    await request(app).get("/api/doctors/"+state.doctorA.id+"/slots?date="+state.mondayDate)
      .auth(state.tokens.adminB,{type:"bearer"}).expect(403);
    // Patient cannot create a doctor
    const patientCreateDoc = await request(app)
      .post("/api/doctors")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({
        name: "Unauthorized Doc",
        email: makeEmail("unauthdoc"),
        password: "Password123",
        specialization: "Dermatology",
      });
    expect(patientCreateDoc.status).toBe(403);

    // Clinic Admin B cannot update Clinic A's doctor
    const crossUpdateDoc = await request(app)
      .patch(`/api/doctors/${state.doctorA.id}`)
      .set("Authorization", `Bearer ${state.tokens.adminB}`)
      .send({ consultationFee: 100 });
    expect(crossUpdateDoc.status).toBe(403);
    expect(crossUpdateDoc.body.code).toBe("CROSS_CLINIC_ACCESS_DENIED");

    // Clinic Admin B cannot update Clinic A's details
    const crossUpdateClinic = await request(app)
      .patch(`/api/clinics/${state.clinicA.id}`)
      .set("Authorization", `Bearer ${state.tokens.adminB}`)
      .send({ name: "Hijacked Name" });
    expect(crossUpdateClinic.status).toBe(403);
    expect(crossUpdateClinic.body.code).toBe("CROSS_CLINIC_ACCESS_DENIED");

    // Doctor B cannot modify Doctor A's availability
    const crossAvail = await request(app)
      .put(`/api/doctors/${state.doctorA.id}/availability`)
      .set("Authorization", `Bearer ${state.tokens.doctorB}`)
      .send({ availabilities: [] });
    expect(crossAvail.status).toBe(403);
  });

  it("computes available slots in Asia/Kolkata and books valid appointment", async () => {
    const slotsRes = await request(app)
      .get(`/api/doctors/${state.doctorA.id}/slots?date=${state.mondayDate}`)
      .set("Authorization", `Bearer ${state.tokens.patient1}`);
    expect(slotsRes.status).toBe(200);
    expect(slotsRes.body.data.timeZone).toBe("Asia/Kolkata");
    expect(slotsRes.body.data.slots.length).toBe(12); // 3 hours / 15 mins = 12 slots
    expect(slotsRes.body.data.slots[0].start.localTime).toBe("09:00");

    // Book 09:00 IST on that Monday
    const slot0900Utc = localDateTimeToUtc(state.mondayDate, "09:00", "Asia/Kolkata").toISOString();
    const bookRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({
        doctorId: state.doctorA.id,
        scheduledAt: slot0900Utc,
        reason: "Chest discomfort evaluation",
      });

    expect(bookRes.status).toBe(201);
    expect(bookRes.body.data.appointment.status).toBe("BOOKED");
    expect(bookRes.body.data.appointment.displayTime.scheduledAt.localTime).toBe("09:00");

    // Slots endpoint now shows 09:00 as unavailable
    const slotsAfter = await request(app)
      .get(`/api/doctors/${state.doctorA.id}/slots?date=${state.mondayDate}`)
      .set("Authorization", `Bearer ${state.tokens.patient1}`);
    expect(slotsAfter.body.data.slots[0].available).toBe(false);
  });

  it("rejects invalid bookings and bookings outside doctor availability", async () => {
    // Past timestamp
    const pastRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({
        doctorId: state.doctorA.id,
        scheduledAt: "2024-01-01T04:30:00.000Z",
      });
    expect(pastRes.status).toBe(400);
    expect(pastRes.body.code).toBe("PAST_APPOINTMENT");

    // Outside working hours (Monday 14:00 IST; doctor only works 09:00-12:00)
    const outsideHoursUtc = localDateTimeToUtc(state.mondayDate, "14:00", "Asia/Kolkata").toISOString();
    const outsideRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({
        doctorId: state.doctorA.id,
        scheduledAt: outsideHoursUtc,
      });
    expect(outsideRes.status).toBe(400);
    expect(outsideRes.body.code).toBe("OUTSIDE_DOCTOR_AVAILABILITY");

    // Closed day (Tuesday)
    const closedDayUtc = localDateTimeToUtc(state.tuesdayDate, "10:00", "Asia/Kolkata").toISOString();
    const closedRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({
        doctorId: state.doctorA.id,
        scheduledAt: closedDayUtc,
      });
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.code).toBe("OUTSIDE_DOCTOR_AVAILABILITY");
  });

  it("rejects overlapping appointment intervals via PostgreSQL exclusion constraint", async () => {
    // 09:00-09:15 IST is already booked; try booking 09:05-09:20 IST
    const overlappingUtc = localDateTimeToUtc(state.mondayDate, "09:05", "Asia/Kolkata").toISOString();
    const overlapRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient2}`)
      .send({
        doctorId: state.doctorA.id,
        scheduledAt: overlappingUtc,
        reason: "Overlapping attempt",
      });

    expect(overlapRes.status).toBe(409);
    expect(overlapRes.body.code).toBe("APPOINTMENT_CONFLICT");
  });

  it("prevents double-booking when concurrent requests target the exact same slot", async () => {
    const slot1000Utc = localDateTimeToUtc(state.mondayDate, "10:00", "Asia/Kolkata").toISOString();

    const [r1, r2, r3] = await Promise.all([
      request(app)
        .post("/api/appointments")
        .set("Authorization", `Bearer ${state.tokens.patient1}`)
        .send({ doctorId: state.doctorA.id, scheduledAt: slot1000Utc, reason: "Race 1" }),
      request(app)
        .post("/api/appointments")
        .set("Authorization", `Bearer ${state.tokens.patient2}`)
        .send({ doctorId: state.doctorA.id, scheduledAt: slot1000Utc, reason: "Race 2" }),
      request(app)
        .post("/api/appointments")
        .set("Authorization", `Bearer ${state.tokens.patient2}`)
        .send({ doctorId: state.doctorA.id, scheduledAt: slot1000Utc, reason: "Race 3" }),
    ]);

    const statuses = [r1.status, r2.status, r3.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409]);
  });

  it("supports rescheduling, cancellation, and freeing cancelled slots", async () => {
    const slot1030Utc = localDateTimeToUtc(state.mondayDate, "10:30", "Asia/Kolkata").toISOString();
    const slot1045Utc = localDateTimeToUtc(state.mondayDate, "10:45", "Asia/Kolkata").toISOString();
    const slot0900Utc = localDateTimeToUtc(state.mondayDate, "09:00", "Asia/Kolkata").toISOString();

    const bookRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient2}`)
      .send({ doctorId: state.doctorA.id, scheduledAt: slot1030Utc });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.data.appointment.id;

    // Rescheduling into occupied 09:00 slot fails with 409
    const conflictResched = await request(app)
      .patch(`/api/appointments/${apptId}/reschedule`)
      .set("Authorization", `Bearer ${state.tokens.patient2}`)
      .send({ scheduledAt: slot0900Utc });
    expect(conflictResched.status).toBe(409);

    // Rescheduling into free 10:45 slot succeeds
    const okResched = await request(app)
      .patch(`/api/appointments/${apptId}/reschedule`)
      .set("Authorization", `Bearer ${state.tokens.patient2}`)
      .send({ scheduledAt: slot1045Utc });
    expect(okResched.status).toBe(200);
    expect(okResched.body.data.appointment.displayTime.scheduledAt.localTime).toBe("10:45");

    // Cancel appointment
    const cancelRes = await request(app)
      .post(`/api/appointments/${apptId}/cancel`)
      .set("Authorization", `Bearer ${state.tokens.patient2}`)
      .send({ cancellationReason: "Schedule changed" });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.appointment.status).toBe("CANCELLED");

    // Cancelled 10:45 slot is free again and can be rebooked
    const rebookRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({ doctorId: state.doctorA.id, scheduledAt: slot1045Utc });
    expect(rebookRes.status).toBe(201);
  });

  it("handles check-in, consultation lifecycle, and rejects invalid status transitions", async () => {
    const slot1100Utc = localDateTimeToUtc(state.mondayDate, "11:00", "Asia/Kolkata").toISOString();
    const bookRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({ doctorId: state.doctorA.id, scheduledAt: slot1100Utc });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.data.appointment.id;

    // Invalid transition: Doctor cannot start before check-in
    const prematureStart = await request(app)
      .post(`/api/appointments/${apptId}/start`)
      .set("Authorization", `Bearer ${state.tokens.doctorA}`);
    expect(prematureStart.status).toBe(400);
    expect(prematureStart.body.code).toBe("INVALID_STATUS_TRANSITION");

    // Patient cannot check themselves in
    const patientCheckIn = await request(app)
      .post(`/api/appointments/${apptId}/check-in`)
      .set("Authorization", `Bearer ${state.tokens.patient1}`);
    expect(patientCheckIn.status).toBe(403);

    // Receptionist A checks in patient -> assigns tokenNumber
    const checkInRes = await request(app)
      .post(`/api/appointments/${apptId}/check-in`)
      .set("Authorization", `Bearer ${state.tokens.receptionistA}`);
    expect(checkInRes.status).toBe(200);
    expect(checkInRes.body.data.appointment.status).toBe("CHECKED_IN");
    expect(checkInRes.body.data.appointment.tokenNumber).toBe(1);

    // Doctor A starts consultation -> IN_PROGRESS
    const startRes = await request(app)
      .post(`/api/appointments/${apptId}/start`)
      .set("Authorization", `Bearer ${state.tokens.doctorA}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.appointment.status).toBe("IN_PROGRESS");

    // Doctor A completes consultation -> COMPLETED
    const completeRes = await request(app)
      .post(`/api/appointments/${apptId}/complete`)
      .set("Authorization", `Bearer ${state.tokens.doctorA}`)
      .send({ notes: "Vitals stable; follow up in 2 weeks." });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.appointment.status).toBe("COMPLETED");

    // Terminal state: cannot cancel COMPLETED appointment
    const cancelCompleted = await request(app)
      .post(`/api/appointments/${apptId}/cancel`)
      .set("Authorization", `Bearer ${state.tokens.adminA}`);
    expect(cancelCompleted.status).toBe(400);
    expect(cancelCompleted.body.code).toBe("INVALID_STATUS_TRANSITION");
  });

  it("enforces patient data isolation and cross-clinic tenant isolation on records", async () => {
    // Patient 1 updates own profile
    const updateProfile = await request(app)
      .patch("/api/patients/me")
      .set("Authorization", `Bearer ${state.tokens.patient1}`)
      .send({ bloodGroup: "O+", allergies: "None" });
    expect(updateProfile.status).toBe(200);
    expect(updateProfile.body.data.patient.patientProfile.bloodGroup).toBe("O+");

    // Patient 2 cannot read Patient 1's record
    const patient2Access = await request(app)
      .get(`/api/patients/${state.patient1.id}`)
      .set("Authorization", `Bearer ${state.tokens.patient2}`);
    expect(patient2Access.status).toBe(403);

    // Receptionist B (Clinic B) cannot read Patient 1 (who only visited Clinic A)
    const crossClinicPatient = await request(app)
      .get(`/api/patients/${state.patient1.id}`)
      .set("Authorization", `Bearer ${state.tokens.receptionistB}`);
    expect(crossClinicPatient.status).toBe(403);
    expect(crossClinicPatient.body.code).toBe("CROSS_CLINIC_ACCESS_DENIED");

    // Receptionist A (Clinic A) CAN read Patient 1
    const sameClinicPatient = await request(app)
      .get(`/api/patients/${state.patient1.id}`)
      .set("Authorization", `Bearer ${state.tokens.receptionistA}`);
    expect(sameClinicPatient.status).toBe(200);
    expect(sameClinicPatient.body.data.patient).not.toHaveProperty("patientProfile");

    // Receptionist B cannot check in or view Clinic A appointments
    const clinicAAppts = await request(app)
      .get("/api/appointments")
      .set("Authorization", `Bearer ${state.tokens.receptionistA}`);
    const sampleClinicAId = clinicAAppts.body.data.appointments[0].id;

    const crossClinicAppt = await request(app)
      .get(`/api/appointments/${sampleClinicAId}`)
      .set("Authorization", `Bearer ${state.tokens.receptionistB}`);
    expect(crossClinicAppt.status).toBe(403);
    expect(crossClinicAppt.body.code).toBe("CROSS_CLINIC_ACCESS_DENIED");
  });

  it("supports pagination, filtering, and searching across doctors and appointments", async () => {
    const docFilter = await request(app)
      .get("/api/doctors?specialization=Cardio&page=1&limit=5")
      .set("Authorization", `Bearer ${state.tokens.patient1}`);
    expect(docFilter.status).toBe(200);
    expect(docFilter.body.data.doctors.some((d) => d.id === state.doctorA.id)).toBe(true);
    expect(docFilter.body.meta.page).toBe(1);

    const apptFilter = await request(app)
      .get(`/api/appointments?status=COMPLETED&date=${state.mondayDate}&page=1&limit=2`)
      .set("Authorization", `Bearer ${state.tokens.receptionistA}`);
    expect(apptFilter.status).toBe(200);
    expect(apptFilter.body.data.appointments.length).toBeGreaterThanOrEqual(1);
    expect(apptFilter.body.data.appointments.every((a) => a.status === "COMPLETED")).toBe(true);
    expect(apptFilter.body.meta.limit).toBe(2);
  });
});
