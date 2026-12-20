import { watch, auditPage } from "./quality.mjs";
import { reports } from "./analytics.mjs";
import { queueFlow } from "./queue.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function staffFlow({
  clinical,
  redis,
  io,
  patient,
  browser,
  base,
  prisma,
  doctor,
  tomorrow,
  visit,
  button,
  text,
  fits,
  errors,
}) {
  const pass = randomUUID() + "Az3";
  const account = async (role, width) => {
    const p = await browser.newPage({ viewport: { width, height: 830 } });
    p.setDefaultTimeout(5500);
    watch(p);
    p.on("pageerror", (e) => errors.push(e.name));
    await p.goto(base + "/login");
    await p.fill("[name=email]", role + "@clinicflow.example");
    await p.fill("#password", pass);
    await button(p, "Sign in");
    await buttonReady(p, "Sign out");
    if (role !== "newdoctor") await auditPage(p, role);
    await fits(p);
    return p;
  };
  const buttonReady = (p, name) =>
    p.getByRole("button", { name, exact: true }).first().waitFor();
  const confirm = async (p) => {
    await button(p, "Confirm");
    await p.locator("dialog").waitFor({ state: "detached" });
  };
  const credentials = async (p, role) => {
    await p.fill("dialog [name=name]", "Test " + role);
    await p.fill("dialog [name=email]", role + "@clinicflow.example");
    await p.fill("dialog [name=password]", pass);
  };
  const setup = await browser.newContext();
  const response = await setup.request.post(base + "/api/auth/register", {
    data: {
      name: "Test Owner",
      email: "owner@clinicflow.example",
      password: pass,
    },
  });
  assert.equal(response.status(), 201);
  const owner = await prisma.user.update({
    where: { email: "owner@clinicflow.example" },
    data: { role: "SUPER_ADMIN" },
  });
  await setup.close();
  await prisma.user.update({
    where: { id: doctor.userId },
    data: { passwordHash: owner.passwordHash },
  });
  const platform = await account("owner", 1280);
  await button(platform, "Create clinic");
  await platform.fill("dialog [name=name]", "Second Clinic");
  await platform.fill("dialog [name=address]", "Other Street");
  await confirm(platform);
  await text(platform, "Second Clinic");
  const other = await prisma.clinic.findFirstOrThrow({
    where: { name: "Second Clinic" },
  });
  const second = platform
    .locator("article")
    .filter({ hasText: "Second Clinic" });
  await button(second, "Deactivate");
  await confirm(platform);
  await button(second, "Activate");
  await confirm(platform);
  await platform.fill("input[name=search]", "Sample");
  await button(platform, "Search");
  await second.waitFor({ state: "detached" });
  await button(platform, "Manage team");
  await button(platform, "Assign staff");
  await platform.selectOption("dialog select", "CLINIC_ADMIN");
  await credentials(platform, "admin");
  await confirm(platform);
  console.log(
    "Platform clinic creation, status, filtering and admin assignment passed",
  );
  const admin = await account("admin", 375);
  await text(admin, "Total");
  await button(admin, "My clinics");
  await button(admin, "Edit clinic");
  await admin.fill("dialog [name=address]", "Updated Avenue");
  await confirm(admin);
  await text(admin, "Updated Avenue");
  await button(admin, "Manage team");
  await button(admin, "Assign staff");
  await credentials(admin, "reception");
  await confirm(admin);
  await button(admin, "Suspend");
  await confirm(admin);
  await button(admin, "Restore");
  await confirm(admin);
  await button(admin, "Create doctor");
  await credentials(admin, "newdoctor");
  await admin.fill("dialog [name=specialization]", "Neurology");
  await confirm(admin);
  await text(admin, "Test newdoctor");
  await fits(admin);
  assert.equal(
    (
      await admin.request.get(base + "/api/clinics/" + other.id + "/staff")
    ).status(),
    403,
  );
  console.log(
    "Clinic editing, membership suspension and restoration, doctor creation and cross-clinic denial passed",
  );
  const desk = await account("reception", 375);
  await button(desk, "Patients");
  await desk.fill("[name=search]", "Test Patient");
  await button(desk, "Search");
  await desk.getByRole("rowheader", { name: "Test Patient" }).waitFor();
  await fits(desk);
  assert.equal(
    (await desk.request.get(base + "/api/doctors/me")).status(),
    403,
  );
  await button(desk, "Appointments");
  await desk.fill("[type=date]", tomorrow);
  await button(desk, "Check in");
  await button(desk, "Confirm check in");
  await text(desk, "Token #1");
  await fits(desk);
  const doc = await account("doctor", 1280);
  await button(doc, "Upcoming");
  await text(doc, "Token #1");
  await button(doc, "Checked in");
  await doc.fill("[type=date]", tomorrow);
  await button(doc, "Details");
  await text(doc, "Appointment details");
  await button(doc, "Close");
  await button(doc, "Start consultation");
  await button(doc, "Confirm start consultation");
  await text(doc, "No matching appointments");
  await button(doc, "Appointments");
  await buttonReady(doc, "Complete consultation");
  console.log(
    "Reception patient search, check-in, token, doctor details and start passed",
  );
  return async () => {
    if (clinical) {
      const path = base + "/api/clinical/" + visit.id;
      for (const actor of [admin, desk, platform])
        assert.equal((await actor.request.get(path)).status(), 403);
      await button(doc, "Clinical records");
      await doc.fill("[name=chiefComplaint]", "Test complaint");
      await doc.fill("[name=observations]", "Private fixture");
      await button(doc, "Save draft");
      await text(doc, "Draft saved");
      assert.equal(
        (await (await patient.request.get(path)).json()).data.note,
        null,
      );
      await doc.fill("[name=diagnosis]", "Synthetic entry");
      await doc.fill("[name=followUp]", "Test follow-up");
      await button(doc, "Save draft");
      await text(doc, "Revision history (1)");
      await button(doc, "Finalize consultation");
      await button(doc, "Confirm finalization");
      await text(doc, "Finalized");
      await button(doc, "Prescription");
      await button(doc, "Add medicine");
      for (const i of [0, 1]) {
        for (const name of ["name", "dosage", "duration", "frequency"]) {
          await doc
            .locator("dialog [name=" + name + "]")
            .nth(i)
            .fill("Test " + name + " " + i);
        }
      }
      await button(doc, "Save draft");
      await button(doc, "Finalize prescription");
      await button(doc, "Confirm finalization");
      await text(doc, "Finalized");
      await button(doc, "Close");
      await button(patient, "Visit summary");
      await text(patient, "Test follow-up");
      await text(patient, "Test name 1");
      await fits(patient);
      assert.equal(await patient.getByText("Private fixture").count(), 0);
      await button(patient, "Close");
      console.log(
        "Clinical draft, edit, history, finalize, two medicines, patient summary and staff denial passed",
      );
    }
    await button(doc, "Complete consultation");
    await button(doc, "Confirm complete consultation");
    await doc
      .locator("article")
      .getByText("Completed", { exact: true })
      .waitFor();
    const saved = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
    });
    assert.equal(saved.status, "COMPLETED");
    if (clinical) {
      await button(doc, "History");
      await text(doc, "Consultation history");
      await button(doc, "Clinical records");
      await button(doc, "Start revision");
      await button(doc, "Confirm revision");
      await text(doc, "Revision started");
      await doc.fill("[name=followUp]", "Revised fixture");
      await button(doc, "Save draft");
      await text(doc, "Draft saved");
      await button(patient, "Visit summary");
      await text(patient, "Test follow-up");
      await button(patient, "Close");
      await button(doc, "Finalize consultation");
      await button(doc, "Confirm finalization");
      await text(doc, "Finalized");
      await button(doc, "Close");
      await button(patient, "Visit summary");
      await text(patient, "Revised fixture");
      await button(patient, "Close");
      console.log(
        "Completed consultation history and private-to-published revision passed",
      );
    }
    // Two isolated bookings at 09:00 and 09:45 around the completed 09:15 visit.
    for (const offset of [-15, 30]) {
      const start = visit.scheduledAt.getTime() + offset * 60000;
      await prisma.appointment.create({
        data: {
          patientId: visit.patientId,
          doctorId: doctor.id,
          clinicId: doctor.clinicId,
          scheduledAt: new Date(start),
          endsAt: new Date(start + 900000),
        },
      });
    }
    await desk.selectOption("select", "BOOKED");
    await button(desk, "Refresh");
    await desk
      .getByRole("button", { name: "Reschedule", exact: true })
      .first()
      .click();
    await desk.fill("dialog [type=date]", tomorrow);
    await button(desk, "09:30");
    await button(desk, "Confirm reschedule");
    await desk
      .getByRole("heading", { name: "Appointment rescheduled" })
      .waitFor();
    await button(desk, "Done");
    await desk
      .getByRole("button", { name: "Cancel", exact: true })
      .first()
      .click();
    await button(desk, "Confirm cancellation");
    await text(desk, "Cancellation confirmed");
    await button(desk, "Done");
    await button(desk, "Mark no-show");
    await button(desk, "Confirm mark no-show");
    await text(desk, "No matching appointments");
    assert.equal(
      await prisma.appointment.count({
        where: { doctorId: doctor.id, status: "NO_SHOW" },
      }),
      1,
    );
    await button(admin, "Appointments");
    await admin.fill("[type=date]", tomorrow);
    await admin.locator("dl").getByText("4", { exact: true }).waitFor();
    console.log(
      "Reception reschedule, cancellation, no-show and clinic totals passed",
    );
    await button(doc, "My profile");
    await button(doc, "Edit profile");
    await doc.fill("[name=consultationDurationMinutes]", "20");
    await confirm(doc);
    await button(doc, "Edit hours");
    await doc.locator("[name=start]").first().fill("08:30");
    await confirm(doc);
    await doc.getByText(/Sunday · 08:30/).waitFor();
    const updated = await prisma.doctor.findUniqueOrThrow({
      where: { id: doctor.id },
      include: { availabilities: true },
    });
    assert.equal(updated.consultationDurationMinutes, 20);
    assert.equal(
      updated.availabilities.find((w) => w.dayOfWeek === 0).startTime,
      "08:30",
    );
    await doc.setViewportSize({ width: 320, height: 800 });
    await fits(doc);
    const unrelated = await account("newdoctor", 375);
    assert.equal(
      (
        await unrelated.request.get(base + "/api/appointments/" + visit.id)
      ).status(),
      403,
    );
    assert.equal(
      (
        await unrelated.request.get(base + "/api/patients/" + visit.patientId)
      ).status(),
      403,
    );
    await reports({
      base,
      patient,
      desk,
      admin,
      platform,
      doc,
      doctor,
      tomorrow,
      button,
      text,
      fits,
      clinical,
    });
    await unrelated.goto(base + "/account/platform");
    await unrelated.waitForURL("**/account");
    await text(unrelated, "Consultation schedule");
    if (redis)
      await queueFlow({
        redis,
        io,
        base,
        patient,
        doc,
        desk,
        admin,
        unrelated,
        other,
        prisma,
        doctor,
        visit,
        text,
        button,
        fits,
      });
    console.log(
      "Doctor completion, profile, weekly availability and assignment isolation passed",
    );
  };
}
