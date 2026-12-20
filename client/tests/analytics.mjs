import { auditPage } from "./quality.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function reports({
  base,
  patient,
  desk,
  doc,
  admin,
  platform,
  doctor,
  tomorrow,
  button,
  text,
  fits,
  clinical,
}) {
  for (const p of [patient, desk]) {
    assert.equal((await p.request.get(base + "/api/analytics")).status(), 403);
    assert.equal(
      await p.getByRole("button", { name: "Analytics", exact: true }).count(),
      0,
    );
  }
  for (const p of [admin, platform, doc]) {
    await button(p, "Analytics");
    await p.waitForSelector("[name=from]");
    if (p !== doc) {
      await p.selectOption("[name=clinicId]", doctor.clinicId);
      await p.selectOption("[name=doctorId]", doctor.id);
    } else {
      assert.equal(await p.inputValue("[name=interval]"), "week");
      assert.equal(await p.locator("[name=doctorId]").count(), 0);
    }
    await p.fill("[name=from]", tomorrow);
    await p.fill("[name=to]", tomorrow);
    await button(p, "Apply filters");
    await text(p, tomorrow + " – " + tomorrow);
    const visits = p
      .locator("dt")
      .filter({ hasText: /^Appointments$/ })
      .locator("..")
      .locator("dd");
    assert.equal(await visits.innerText(), "4");
    await p.locator("figure svg.recharts-surface").first().waitFor();
    await fits(p);
    if (p === platform) {
      await text(p, "Clinic performance");
      await auditPage(p, "reports");
    }
  }
  const download = admin.waitForEvent("download");
  await button(admin, "Download CSV");
  const csv = await readFile(await (await download).path(), "utf8");
  assert(csv.includes('"summary"') && csv.includes('"Sample Clinic"'));
  assert(!csv.includes("Test Patient"));
  if (clinical) {
    await button(admin, "Audit log");
    await admin.selectOption("[name=action]", "assign");
    await button(admin, "Apply filters");
    await admin
      .getByText(/Membership · assign/)
      .first()
      .waitFor();
    await fits(admin);
    await button(platform, "Audit log");
    await platform.selectOption("[name=action]", "export");
    await button(platform, "Apply filters");
    await platform
      .getByText(/Report · export/)
      .first()
      .waitFor();
    await fits(platform);
  }
  console.log(
    "Admin, platform and doctor analytics, chart rendering, filters, CSV, mobile layout and access checks passed",
  );
}
