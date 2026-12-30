import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { captureOrdinary, ordinaryReader } from "./ordinary-reader";
import { pool, serveDashboard } from "./local-pool";
import type { OrdinarySnapshot } from "./src/ordinary";

// Check a completed, isolated retarget run independently of the live UI reader.
const reader = await captureOrdinary(ordinaryReader(join(pool, "target/ordinary-regtest"), "regtest"));
const text = await reader("/stats/ordinary.json");
assert.ok(text);
const { samples }: OrdinarySnapshot = JSON.parse(text);
assert.equal(samples[0].accepted, "0");
const end = samples[samples.length - 1];
assert.equal(end.accepted, "2");
assert.equal(end.difficulty, "3");
const work = samples.flatMap((sample, i) => {
  if (!i) return [];
  const previous = samples[i - 1];
  assert.equal(sample.started, samples[0].started);
  const count = BigInt(sample.accepted) - BigInt(previous.accepted);
  const difficulty = BigInt(sample.difficulty) - BigInt(previous.difficulty);
  if (count === 0n) {
    assert.equal(difficulty, 0n);
    return [];
  }
  return [[String(count), String(difficulty)]];
});
assert.deepEqual(work, [
  ["1", "2"],
  ["1", "1"],
]);

const base = samples.findLast((s) => s.time <= end.time - 300000) ?? samples[0];
const expected =
  (Number(BigInt(end.difficulty) - BigInt(base.difficulty)) * 2 ** 32 * 1000) / (end.time - base.time);
const server = serveDashboard(0, "archive", "output/ordinary-regtest", reader);
const browser = await chromium.launch({ channel: "chrome" });
try {
  await mkdir("output/playwright", { recursive: true });
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.name));
    page.setDefaultTimeout(7000);
    const choose = async (name: string) => {
      if (width < 681) await page.getByRole("button", { name: "Navigation" }).click();
      await page.getByRole("button", { name, exact: true }).click();
    };
    await page.goto(server.url.href);
    await page.getByTestId("feed-status").filter({ hasText: "Saved ordinary · Regtest" }).waitFor();
    for (const view of ["Overview", "Ambient"]) {
      await choose(view);
      assert.equal(await page.getByTestId("accepted").innerText(), "2");
      assert.equal(await page.getByTestId("difficulty").innerText(), "3");
      const unit = await page.locator(".rate > span").first().innerText();
      const units: Record<string, number> = { "H/s": 1, "kH/s": 1e3, "MH/s": 1e6, "GH/s": 1e9 };
      assert.ok(Object.hasOwn(units, unit));
      assert.equal(await page.locator(".rate strong").innerText(), (expected / units[unit]).toFixed(2));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.screenshot({ path: `output/playwright/ordinary-${view}-${width}.png` });
      await page.getByRole("button", { name: "1H", exact: true }).click();
      await page.getByTestId("history-status").filter({ hasText: "Last sample" }).waitFor();
      if (end.rate !== null) await page.getByTestId("history-segment").first().waitFor();
      await page.getByRole("button", { name: "Latest", exact: true }).click();
    }
    await choose("Activity");
    await page.getByTestId("work-interval").first().waitFor();
    assert.deepEqual(await page.getByTestId("accepted-delta").allTextContents(), ["1", "1"]);
    assert.deepEqual(await page.getByTestId("work-delta").allTextContents(), ["2", "1"]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.screenshot({ path: `output/playwright/ordinary-activity-${width}.png` });
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Verified ${width}px Overview, Ambient, history and 2 → 1 work intervals.`);
  }
} finally {
  await browser.close();
  server.stop(true);
}
