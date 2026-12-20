import assert from "node:assert/strict";
import { io as connect } from "socket.io-client";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

export async function queueFlow({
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
}) {
  async function socket(page, short = false) {
    const cookies = page ? await page.context().cookies(base) : [];
    if (short) {
      const { default: jwt } =
        await import("../../server/node_modules/jsonwebtoken/index.js");
      const access = cookies.find((c) => c.name === "cf_access_token");
      const { sub, role, familyId } = jwt.verify(
        access.value,
        process.env.JWT_ACCESS_SECRET,
        { algorithms: ["HS256"] },
      );
      access.value = jwt.sign(
        { sub, role, familyId, type: "access" },
        process.env.JWT_ACCESS_SECRET,
        {
          issuer: "clinicflow-api",
          audience: "clinicflow-client",
          expiresIn: "3s",
        },
      );
    }
    return connect(base, {
      forceNew: true,
      autoConnect: false,
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: {
        Origin: base,
        Cookie: cookies.map((c) => c.name + "=" + c.value).join("; "),
      },
      auth: { csrf: cookies.find((c) => c.name === "cf_csrf_token")?.value },
    });
  }
  const wait = (s, event) =>
    once(s, event, { signal: AbortSignal.timeout(6000) });
  const anon = await socket();
  const refused = wait(anon, "connect_error");
  anon.connect();
  await refused;
  anon.disconnect();
  const short = await socket(patient, true);
  const expired = wait(short, "session:expired");
  const closed = wait(short, "disconnect");
  short.connect();
  await Promise.all([expired, closed]);
  console.log("Socket access expiry disconnected session");
  const outside = await prisma.doctor.create({
    data: {
      clinic: { connect: { id: other.id } },
      specialization: "Test",
      user: {
        create: {
          name: "Outside",
          role: "DOCTOR",
          email: randomUUID() + "@clinicflow.example",
          passwordHash: randomUUID(),
        },
      },
    },
  });
  for (const page of [desk, patient]) {
    const s = await socket(page);
    try {
      s.connect();
      await wait(s, "connect");
      const response = await s
        .timeout(3000)
        .emitWithAck("queue:subscribe", { doctorId: outside.id });
      assert.equal(response.ok, false);
      assert.equal(
        (
          await s
            .timeout(3000)
            .emitWithAck("queue:subscribe", { room: "clinic:" + other.id })
        ).ok,
        false,
      );
    } finally {
      s.disconnect();
    }
  }
  console.log(
    "Anonymous handshake, cross-clinic and arbitrary room rejection passed",
  );
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Kolkata",
  });
  const start = new Date(today + "T11:00:00+05:30");
  const row = await prisma.appointment.create({
    data: {
      patientId: visit.patientId,
      doctorId: doctor.id,
      clinicId: doctor.clinicId,
      scheduledAt: start,
      endsAt: new Date(+start + 1200000),
      reason: "Private test reason",
    },
  });
  await patient.getByRole("link", { name: "Queue", exact: true }).click();
  for (const p of [desk, doc, admin]) await button(p, "Live queue");
  for (const p of [desk, doc, patient, admin]) {
    await text(p, "Live updates");
    await fits(p);
  }
  const live = () =>
    [...io.sockets.sockets.values()].filter(
      (s) => s.data.actor.id === row.patientId,
    );
  if (io) assert.equal(live().length, 1);
  await button(desk, "Check in");
  await button(desk, "Confirm check in");
  await text(patient, "You’re next. Please stay nearby.");
  await button(doc, "Call next");
  await button(doc, "Confirm call next");
  await text(patient, "Your token has been called. Please go to the doctor.");
  await text(admin, "Patient called");
  const data = await (await patient.request.get(base + "/api/queues")).json();
  const entry = data.data.queues.find((q) => q.doctorId === doctor.id)
    .entries[0];
  assert.equal(entry.id, row.id);
  for (const field of [
    "name",
    "patientId",
    "notes",
    "reason",
    "diagnosis",
    "prescription",
  ])
    assert(!Object.hasOwn(entry, field));
  const previous = io ? live()[0].id : null;
  if (io) {
    live()[0].conn.close();
    await patient.getByText(/Disconnected/).waitFor();
  }
  await button(doc, "Start consultation");
  await button(doc, "Confirm start consultation");
  await text(patient, "Live updates");
  await text(patient, "Your consultation is underway.");
  if (io) assert.equal(live().length, 1);
  if (io) assert.notEqual(live()[0].id, previous);
  console.log(
    io
      ? "Four dashboards, check-in, call-next, private updates and reconnection passed"
      : "Four dashboards, check-in, call-next and private updates passed",
  );
  redis.stop();
  await patient.getByText(/Cache offline/).waitFor({ timeout: 12000 });
  const degraded = await (
    await patient.request.get(base + "/api/queues")
  ).json();
  assert.equal(degraded.data.queues[0].currentToken, 1);
  assert.equal(degraded.data.queues[0].cache, "unavailable");
  await redis.start();
  await patient
    .getByText(/Cache offline/)
    .waitFor({ state: "detached", timeout: 15000 });
  const fresh = await (await patient.request.get(base + "/api/queues")).json();
  assert.equal(fresh.data.queues[0].cache, "hit");
  assert.equal(fresh.data.queues[0].currentToken, 1);
  await button(doc, "Complete consultation");
  await button(doc, "Confirm complete consultation");
  await text(patient, "Completed");
  const session = await socket(unrelated);
  session.connect();
  await wait(session, "connect");
  const revoked = wait(session, "disconnect");
  await button(unrelated, "Sign out");
  await revoked;
  session.disconnect();
  console.log(
    "Redis outage, reconstruction, completion and logout revocation passed",
  );
}
