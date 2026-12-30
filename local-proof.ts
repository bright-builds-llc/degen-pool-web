import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import type { Snapshot } from "./src/regtest";

/** Inspect the actual regtest build on the same origin as the aggregate feed. */
export async function openProof(url: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1366, height: 930 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(20000);
  async function waitFor(name: string, value: string) {
    await page.getByTestId(name).filter({ hasText: value }).waitFor();
  }
  try {
    await mkdir("output/playwright", { recursive: true });
    await page.goto(url);
    await waitFor("feed-status", "Regtest · Strict");
    await waitFor("accepted", "0");
    assert.equal(await page.locator(".rate").count(), 0);
    assert.equal((await page.request.get(new URL("/metrics", url).href)).status(), 404);
  } catch (error) {
    await browser.close();
    throw error;
  }
  async function checkHistory(recovered: boolean) {
    const response = await page.request.get(new URL("/stats/history/1H.json", url).href);
    assert.ok(response.ok());
    const { points } = await response.json();
    const prior = points.findLast((p: { rate: number | null }) => p.rate !== null && p.rate > 0);
    assert.ok(prior, "No completed five-minute rate");
    if (recovered) {
      assert.notEqual(points.at(-1).segment, prior.segment);
      assert.equal(points.at(-1).rate, null);
    }
    await page.getByRole("button", { name: "1H", exact: true }).click();
    await page.getByTestId("history-segment").first().waitFor();
    await page.screenshot({
      path: recovered
        ? "output/playwright/history-recovered.png"
        : "output/playwright/history-before.png",
    });
    await page.getByRole("button", { name: "Live", exact: true }).click();
    console.log(
      recovered
        ? "History restored across collector restart."
        : "Verified five-minute history in Ambient.",
    );
  }
  return {
    checkHistory,
    close: () => browser.close(),
    async checkDelayed() {
      await waitFor("feed-status", "Data delayed");
      await waitFor("accepted", "1");
      await page.screenshot({ path: "output/playwright/regtest-delayed.png" });
    },
    async checkReading(accepted: number, snapshot: Snapshot) {
      await waitFor("feed-status", "Regtest · Strict");
      await waitFor("accepted", String(accepted));
      await waitFor("difficulty", String(accepted));
      if (accepted === 1) {
        const rate = await page.locator(".rate").evaluate((node) => ({
          value: Number(node.querySelector("strong")?.textContent),
          unit: node.querySelector("span")?.textContent,
        }));
        const units: Record<string, number> = {
          "kH/s": 1e3,
          "MH/s": 1e6,
          "GH/s": 1e9,
          "TH/s": 1e12,
          "H/s": 1,
        };
        const divisor = units[rate.unit ?? ""];
        // The browser and sampler poll independently. Accept only an actual observation.
        const matches = snapshot.samples.some((s, i) => {
          if (s.accepted !== 1) return false;
          const first =
            snapshot.samples.findLast((v, j) => j < i && v.time <= s.time - 300000) ??
            snapshot.samples[0];
          const expected =
            ((s.difficulty - first.difficulty) * 2 ** 32) / ((s.time - first.time) / 1000);
          return rate.value > 0 && rate.value === Number((expected / divisor).toFixed(2));
        });
        assert.ok(matches, "Browser estimate disagrees with accepted work");
        console.log(`Verified rendered estimate ${rate.value} ${rate.unit} against Hydrapool counters.`);
        const painted = await page.locator(".plot").evaluate((plot) => ({
          one: plot.getAttribute("aria-valuemax") === "0",
          fill: Boolean(plot.querySelector("polygon")),
        }));
        assert.equal(painted.fill, !painted.one, "The area must begin with two observations");
        await page.screenshot({ path: "output/playwright/regtest-overview.png" });
        await page.getByRole("button", { name: "Ambient", exact: true }).click();
        await page.locator(".ambient .rate").waitFor();
      } else {
        // The first post-outage reading is a baseline, never a spike.
        assert.equal(await page.locator(".rate").count(), 0);
        await checkHistory(true);
        await page.getByRole("button", { name: "Activity", exact: true }).click();
        await page.getByRole("heading", { name: "Sample activity" }).waitFor();
        await page.screenshot({ path: "output/playwright/regtest-recovered.png" });
      }
      assert.deepEqual(errors, []);
    },
  };
}
