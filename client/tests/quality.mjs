import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const issues = [];
export function watch(page) {
  page.on("console", (entry) => {
    if (entry.type() !== "error") return;
    // Denied requests, conflicts and offline mode are exercised deliberately.
    if (
      !/^Failed to load resource: (net::ERR_INTERNET_DISCONNECTED|the server responded with a status of (401|403|409|503))/.test(
        entry.text(),
      )
    ) {
      const category =
        entry
          .text()
          .match(
            /status of [0-9]{3}|net::ERR_[A-Z_]+|WebSocket connection|favicon|Warning|^Error/,
          )?.[0] ?? "other";
      console.log(
        "QA console",
        category,
        entry.location().url.endsWith("favicon.ico") ? "favicon" : "page",
      );
      issues.push(category);
    }
  });
}
export async function auditPage(page, view) {
  await page.evaluate(readFileSync(axe, "utf8"));
  const results = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
    });
    return violations.map((v) => [
      v.id,
      v.impact,
      v.nodes.length,
      v.nodes[0].target[0].split(/[.#]/)[0].slice(0, 10),
    ]);
  });
  console.log("Axe", view, JSON.stringify(results));
  if (results.some(([, impact]) => ["critical", "serious"].includes(impact)))
    issues.push(view);
}
export function verifyQuality() {
  console.log("Unexpected browser issues", issues.length);
  assert.equal(issues.length, 0);
}
export async function tablet(browser, base, fits) {
  const page = await browser.newPage({
    viewport: { width: 768, height: 1024 },
  });
  watch(page);
  await page.goto(base);
  await page.locator("h1").waitFor();
  await fits(page);
  await auditPage(page, "landing");
  const links = await page
    .locator("a")
    .evaluateAll((nodes) => [...new Set(nodes.map((a) => a.pathname))]);
  assert(links.includes("/login") && links.includes("/register"));
  assert(
    await page
      .locator("a[href^='#']")
      .evaluateAll((nodes) =>
        nodes.every((a) => document.getElementById(a.hash.slice(1))),
      ),
  );
  await page
    .getByRole("link", { name: "Sign in", exact: true })
    .first()
    .click();
  await page.waitForURL("**/login");
  await page
    .getByRole("link", { name: "Create an account", exact: true })
    .click();
  await page.waitForURL("**/register");
  await page.locator("input[name=name]").waitFor();
  await page.locator("input[name=name]").focus();
  await page.keyboard.press("Tab");
  assert(
    await page
      .locator("input[name=email]")
      .evaluate((e) => e === document.activeElement),
  );
  await page.keyboard.press("Enter");
  assert(await page.locator("form").evaluate((el) => !el.checkValidity()));
  await page.fill("[name=name]", "Synthetic");
  await page.fill("[name=email]", "tablet@clinicflow.example");
  await page.fill("#password", "Aa1" + "é".repeat(36));
  await page.keyboard.press("Enter");
  await page.getByRole("alert").waitFor({ timeout: 3000 });
  await fits(page);
  await auditPage(page, "register");
  await page.close();
}
