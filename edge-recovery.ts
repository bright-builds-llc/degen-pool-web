// Exercise a real CloudFront denial in one viewer while other readers stay live.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { parseAccess, selectProof } from "./edge-proof";
import { parseBundle } from "./src/edge";

async function verify() {
  const { network, delayed } = selectProof(process.argv.slice(2));
  assert.ok(!delayed);
  const label = network === "mainnet" ? /^Ordinary · Mainnet$/ : /^Ordinary · Regtest$/;
  const { origin, jar } = parseAccess(JSON.parse(await Bun.stdin.text()));
  const url = origin + "/stats/pool.json";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.addCookies(jar);
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    let external = false;
    await page.route("**/*", (route) => {
      const request = route.request();
      if (request.method() === "GET" && new URL(request.url()).origin === origin)
        return route.continue();
      external = true;
      return route.abort();
    });
    const status = page.getByTestId("feed-status");
    const counters = async () =>
      Promise.all(["accepted", "difficulty", "best"].map((id) => page.getByTestId(id).innerText()));
    const latest = async (response: import("playwright-core").Response) => {
      assert.equal(response.status(), 200);
      const row = parseBundle(await response.json(), Date.now(), network).snapshot.samples.at(-1);
      assert.ok(row && Date.now() - row.time < 35000);
      return row;
    };

    const [first] = await Promise.all([page.waitForResponse(url), page.goto(origin)]);
    const start = await latest(first);
    await status.filter({ hasText: label }).waitFor();
    const prior = await counters();
    assert.deepEqual(prior, [start.accepted, start.difficulty, start.best]);

    await context.clearCookies();
    const denied = await page.waitForResponse(url);
    assert.equal(denied.status(), 403);
    await status.filter({ hasText: "Unavailable" }).waitFor();
    await page.locator(".panel.notice").filter({ hasText: "Collector unavailable" }).waitFor();
    assert.deepEqual(await counters(), prior);

    await context.addCookies(jar);
    const end = await latest(await page.waitForResponse(url));
    await status.filter({ hasText: label }).waitFor();
    assert.equal(end.started, start.started);
    assert.ok(end.time > start.time);
    assert.deepEqual(await counters(), [end.accepted, end.difficulty, end.best]);
    assert.equal(external, false);
    console.log(
      "Verified signed 200, denial 403 with retained counters, and fresh 200 on the same pool.",
    );
  } finally {
    await browser.close();
  }
}

try {
  await verify();
} catch {
  console.error("Private edge recovery proof failed.");
  process.exitCode = 1;
}
