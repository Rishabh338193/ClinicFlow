import "dotenv/config";
import bcrypt from "bcryptjs";
import prisma from "../src/config/db.js";
import { localDateTimeToUtc } from "../src/utils/timezone.js";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run demo seed script in production environment.");
  process.exit(1);
}

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD;
if (!DEMO_PASSWORD || DEMO_PASSWORD.length < 8) {
  console.error(
    "DEMO_SEED_PASSWORD environment variable (min 8 chars) is required to run the development seed script."
  );
  process.exit(1);
}

async function upsertUser({ name, email, phone, role, passwordHash }) {
  return prisma.user.upsert({
    where: { email },
    update: { name, phone, role, isActive: true },
    create: { name, email, phone, role, passwordHash, isActive: true },
  });
}

async function findOrCreateClinic({ name, address, phone, email, timezone }) {
  const existing = await prisma.clinic.findFirst({ where: { name } });
  if (existing) {
    return prisma.clinic.update({
      where: { id: existing.id },
      data: { address, phone, email, timezone, isActive: true },
    });
  }
  return prisma.clinic.create({
    data: { name, address, phone, email, timezone, isActive: true },
  });
}

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  // 1. Demonstration Super Admin
  await upsertUser({
    name: "Aarav Platform Admin",
    email: "superadmin@clinicflow.demo",
    phone: "+91 9000000001",
    role: "SUPER_ADMIN",
    passwordHash,
  });

  // 2. Two Fictional Clinics
  const clinicNorth = await findOrCreateClinic({
    name: "CareWell Health Center (North)",
    address: "14 MG Road, Indiranagar, Bengaluru 560038",
    phone: "+91 8040001001",
    email: "north@carewell.clinicflow.demo",
    timezone: "Asia/Kolkata",
  });

  const clinicSouth = await findOrCreateClinic({
    name: "CareWell Multispecialty Clinic (South)",
    address: "88 Park Street, Koramangala, Bengaluru 560034",
    phone: "+91 8040002002",
    email: "south@carewell.clinicflow.demo",
    timezone: "Asia/Kolkata",
  });

  // 3. Clinic Administrators & Receptionists
  const staffConfigs = [
    {
      name: "Meera Nair",
      email: "admin.north@clinicflow.demo",
      phone: "+91 9000000011",
      role: "CLINIC_ADMIN",
      clinicId: clinicNorth.id,
    },
    {
      name: "Vikram Kulkarni",
      email: "admin.south@clinicflow.demo",
      phone: "+91 9000000012",
      role: "CLINIC_ADMIN",
      clinicId: clinicSouth.id,
    },
    {
      name: "Sneha Joshi",
      email: "reception.north@clinicflow.demo",
      phone: "+91 9000000021",
      role: "RECEPTIONIST",
      clinicId: clinicNorth.id,
    },
    {
      name: "Karan Malhotra",
      email: "reception.south@clinicflow.demo",
      phone: "+91 9000000022",
      role: "RECEPTIONIST",
      clinicId: clinicSouth.id,
    },
  ];

  for (const s of staffConfigs) {
    const user = await upsertUser({ ...s, passwordHash });
    await prisma.clinicMembership.upsert({
      where: { userId_clinicId: { userId: user.id, clinicId: s.clinicId } },
      update: { role: s.role, isActive: true },
      create: { userId: user.id, clinicId: s.clinicId, role: s.role, isActive: true },
    });
  }

  // 4. Four Fictional Doctors (2 per clinic) + Weekly Availability
  const doctorConfigs = [
    {
      name: "Dr. Ananya Rao",
      email: "dr.ananya@clinicflow.demo",
      phone: "+91 9000000101",
      clinicId: clinicNorth.id,
      specialization: "General Medicine",
      consultationFee: 500,
      duration: 15,
    },
    {
      name: "Dr. Siddharth Menon",
      email: "dr.siddharth@clinicflow.demo",
      phone: "+91 9000000102",
      clinicId: clinicNorth.id,
      specialization: "Cardiology",
      consultationFee: 900,
      duration: 20,
    },
    {
      name: "Dr. Kavita Deshmukh",
      email: "dr.kavita@clinicflow.demo",
      phone: "+91 9000000103",
      clinicId: clinicSouth.id,
      specialization: "Pediatrics",
      consultationFee: 600,
      duration: 15,
    },
    {
      name: "Dr. Arjun Verma",
      email: "dr.arjun@clinicflow.demo",
      phone: "+91 9000000104",
      clinicId: clinicSouth.id,
      specialization: "Dermatology",
      consultationFee: 700,
      duration: 15,
    },
  ];

  const createdDoctors = [];
  for (const d of doctorConfigs) {
    const user = await upsertUser({
      name: d.name,
      email: d.email,
      phone: d.phone,
      role: "DOCTOR",
      passwordHash,
    });

    const doctor = await prisma.doctor.upsert({
      where: { userId: user.id },
      update: {
        clinicId: d.clinicId,
        specialization: d.specialization,
        consultationFee: d.consultationFee,
        consultationDurationMinutes: d.duration,
        isAvailable: true,
        isActive: true,
      },
      create: {
        userId: user.id,
        clinicId: d.clinicId,
        specialization: d.specialization,
        consultationFee: d.consultationFee,
        consultationDurationMinutes: d.duration,
        isAvailable: true,
        isActive: true,
      },
    });

    await prisma.clinicMembership.upsert({
      where: { userId_clinicId: { userId: user.id, clinicId: d.clinicId } },
      update: { role: "DOCTOR", isActive: true },
      create: { userId: user.id, clinicId: d.clinicId, role: "DOCTOR", isActive: true },
    });

    // Mon-Fri 09:00-13:00 and 15:00-18:00 IST
    for (const dayOfWeek of [1, 2, 3, 4, 5]) {
      for (const [startTime, endTime] of [
        ["09:00", "13:00"],
        ["15:00", "18:00"],
      ]) {
        await prisma.doctorAvailability.upsert({
          where: {
            doctorId_dayOfWeek_startTime_endTime: {
              doctorId: doctor.id,
              dayOfWeek,
              startTime,
              endTime,
            },
          },
          update: { isActive: true },
          create: {
            doctorId: doctor.id,
            dayOfWeek,
            startTime,
            endTime,
            isActive: true,
          },
        });
      }
    }

    createdDoctors.push(doctor);
  }

  // 5. Multiple Fictional Patients
  const patientConfigs = [
    { name: "Riya Kapoor", email: "riya.patient@clinicflow.demo", phone: "+91 9000000201", bloodGroup: "O+" },
    { name: "Aditya Joshi", email: "aditya.patient@clinicflow.demo", phone: "+91 9000000202", bloodGroup: "A+" },
    { name: "Neha Gupta", email: "neha.patient@clinicflow.demo", phone: "+91 9000000203", bloodGroup: "B+" },
  ];

  const createdPatients = [];
  for (const p of patientConfigs) {
    const patient = await upsertUser({
      name: p.name,
      email: p.email,
      phone: p.phone,
      role: "PATIENT",
      passwordHash,
    });
    await prisma.patientProfile.upsert({
      where: { userId: patient.id },
      update: { bloodGroup: p.bloodGroup },
      create: { userId: patient.id, bloodGroup: p.bloodGroup },
    });
    createdPatients.push(patient);
  }

  // 6. Sample Future Appointments (next Monday at 10:00 and 10:15 IST)
  const now = new Date();
  const daysUntilMonday = ((1 - now.getUTCDay() + 7) % 7) || 7;
  const nextMonday = new Date(now.getTime() + daysUntilMonday * 86400000);
  const mondayStr = nextMonday.toISOString().slice(0, 10);

  const slot1Start = localDateTimeToUtc(mondayStr, "10:00", "Asia/Kolkata");
  const slot1End = new Date(slot1Start.getTime() + 15 * 60000);
  const slot2Start = localDateTimeToUtc(mondayStr, "10:15", "Asia/Kolkata");
  const slot2End = new Date(slot2Start.getTime() + 15 * 60000);

  const sampleBookings = [
    {
      patientId: createdPatients[0].id,
      doctorId: createdDoctors[0].id,
      clinicId: createdDoctors[0].clinicId,
      scheduledAt: slot1Start,
      endsAt: slot1End,
      reason: "Routine health check-up",
    },
    {
      patientId: createdPatients[1].id,
      doctorId: createdDoctors[0].id,
      clinicId: createdDoctors[0].clinicId,
      scheduledAt: slot2Start,
      endsAt: slot2End,
      reason: "Seasonal fever follow-up",
    },
  ];

  for (const booking of sampleBookings) {
    const exists = await prisma.appointment.findFirst({
      where: {
        doctorId: booking.doctorId,
        scheduledAt: booking.scheduledAt,
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
      },
    });
    if (!exists) {
      await prisma.appointment.create({ data: { ...booking, status: "BOOKED" } });
    }
  }

  console.log("Synthetic demo seed completed idempotently.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
