// Receives short-lived, host-only viewer credentials on stdin. Never include
// URLs, cookies, request failures or browser diagnostics in shared output.
import assert from "node:assert/strict";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { parseBundle } from "./src/edge";
import type { Network } from "./src/ordinary";
import { minuteIntervals } from "./src/ordinary-rows";
import { ordinaryDelayed, ordinaryEstimates, ordinaryIntervals } from "./src/ordinary";

const required = ["CloudFront-Policy", "CloudFront-Signature", "CloudFront-Key-Pair-Id"];

/** Limit credentials to the caller's exact HTTPS distribution with no wildcard domain. */
export function parseAccess(input: unknown) {
  if (!input || typeof input !== "object") throw Error("Missing access");
  const { origin, cookies } = input as { origin: string; cookies: Record<string, string> };
  if (typeof origin !== "string" || !/^https:\/\/d[a-z0-9]+\.cloudfront\.net$/.test(origin))
    throw Error("Invalid distribution");
  if (!required.every((key) => Object.hasOwn(cookies, key))) throw Error("Missing cookie");
  const jar = Object.entries(cookies).map(([name, value]) => {
    if (name === "CloudFront-Hash-Algorithm") {
      if (value !== "SHA256") throw Error("Invalid algorithm");
    } else if (!required.includes(name) || typeof value !== "string" || !/^[a-zA-Z0-9~_-]+$/.test(value))
      throw Error("Invalid cookie");
    return { name, value, url: `${origin}/`, secure: true, httpOnly: true, sameSite: "Strict" as const };
  });
  return { origin, jar };
}

function verifyReading(display: string, expected: number | null) {
  const [value, unit] = display.trim().split(/\s+/);
  if (expected === null) return assert.equal(value, "—");
  const index = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s"].indexOf(unit);
  assert.ok(index >= 0);
  const scaled = expected / 1000 ** index;
  assert.equal(value, scaled > 0 && scaled < 0.01 ? "<0.01" : scaled.toFixed(2));
}

/** Compare a rendered dashboard with one validated publication. */
export async function inspectDashboard(
  page: Page,
  width: number,
  data: ReturnType<typeof parseBundle>,
  delayed: boolean,
) {
  const { snapshot, histories } = data;
  const latest = snapshot.samples[snapshot.samples.length - 1];
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const navigate = async (view: string) => {
    if (width < 681) await button("Navigation").click();
    await button(view).click();
  };
  const checkWidth = async () =>
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  await page.getByTestId("accepted").waitFor();
  const network = snapshot.network === "mainnet" ? "Mainnet" : "Regtest";
  const label = `Ordinary · ${network}`;
  assert.equal(
    await page.getByTestId("feed-status").innerText(),
    delayed ? `${label} · Data delayed` : label,
  );
  if (delayed) await page.locator(".panel.notice").filter({ hasText: "Data delayed" }).waitFor();
  assert.equal(await page.evaluate(() => document.cookie), "");
  const maybeRate = ordinaryEstimates(snapshot).at(-1)?.rate;
  for (const view of ["Overview", "Ambient"]) {
    await navigate(view);
    for (const key of ["accepted", "difficulty", "best"] as const)
      assert.equal(await page.getByTestId(key).innerText(), latest[key]);
    if (maybeRate !== undefined) verifyReading(await page.locator(".rate").innerText(), maybeRate);
    else await page.getByText(/Waiting for accepted work/).waitFor();
    verifyReading(await page.getByTestId("ordinary-trend").innerText(), latest.trend);
    assert.equal(await page.getByTestId("ordinary-shares").innerText(), String(latest.shares ?? "—"));
    await checkWidth();
    for (const [range, history] of histories) {
      await button(range).click();
      const panel = page.getByTestId("history-panel");
      await panel.getByText(`Historical hashrate · ${range}`, { exact: true }).waitFor();
      const measured = history.points.findLast((p) => p.rate !== null);
      verifyReading(await panel.locator(".rate").innerText(), measured?.rate ?? null);
      const summary = await panel.locator(".archive-summary b").allInnerTexts();
      verifyReading(summary[0], latest.trend);
      assert.equal(summary[1], latest.shares?.toLocaleString("en-US") ?? "—");
      const status = await panel.getByTestId("history-status").innerText();
      assert.ok(status.includes(`${new Date(latest.time).toISOString().slice(11, 19)} UTC`));
      assert.ok(status.includes(` · ${history.points.length} sample`));
      await checkWidth();
    }
    await button("Live").click();
  }
  await navigate("Activity");
  const intervals =
    snapshot.network === "mainnet" ? minuteIntervals(snapshot) : ordinaryIntervals(snapshot);
  for (const all of [false, true]) {
    if (all) await button("All intervals").click();
    const shown = intervals.filter((row) => all || row.accepted !== "0");
    for (const key of ["accepted", "work"] as const)
      assert.deepEqual(
        await page.getByTestId(`${key}-delta`).allTextContents(),
        shown.map((row) => row[key]),
      );
  }
  await checkWidth();
}

/** A live mainnet check requires an explicit selection. The delayed cold-load proof is regtest only. */
export function selectProof(args: string[]): { network: Network; delayed: boolean } {
  if (args.length === 0) return { network: "regtest", delayed: false };
  if (args.length === 1 && args[0] === "--delayed") return { network: "regtest", delayed: true };
  if (args.length === 1 && args[0] === "--private-mainnet")
    return { network: "mainnet", delayed: false };
  throw Error("Expected one private verification mode");
}

/** Verify the real browser response and resulting interface use one signed origin. */
export async function verifyScreen(
  context: BrowserContext,
  origin: string,
  width: number,
  delayed: boolean,
  network: Network = "regtest",
) {
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  await page.setViewportSize({ width, height: 940 });
  let failed = false;
  const fail = () => {
    failed = true;
  };
  page.on("pageerror", fail);
  page.on("requestfailed", fail);
  const url = `${origin}/stats/pool.json`;
  await page.route("**/*", (route) => {
    const request = route.request();
    const target = new URL(request.url());
    if (
      request.method() === "GET" &&
      target.origin === origin &&
      !target.search &&
      (!target.pathname.startsWith("/stats/") || target.href === url)
    )
      return route.continue();
    fail();
    return route.abort();
  });
  page.on("response", (response) => {
    if (!response.ok() || new URL(response.url()).origin !== origin) fail();
  });
  const [response] = await Promise.all([page.waitForResponse(url), page.goto(origin)]);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()["x-stats-source"], "live");
  const data = parseBundle(await response.json(), Date.now(), network);
  assert.equal(ordinaryDelayed(Date.now() - data.generatedAt), delayed);
  if (!delayed) assert.ok(Date.now() - data.generatedAt < 35_000);
  await inspectDashboard(page, width, data, delayed);
  assert.equal(failed, false);
  await page.close();
  console.log(
    `Verified ${width}px signed ${delayed ? "delayed" : "live"} dashboard, both views, four ranges and Activity.`,
  );
}

if (import.meta.main) {
  let phase = "access validation";
  try {
    const { network, delayed } = selectProof(process.argv.slice(2));
    const { origin, jar } = parseAccess(JSON.parse(await Bun.stdin.text()));
    phase = "launch";
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const context = await browser.newContext({ serviceWorkers: "block" });
      phase = "anonymous denial";
      for (const path of ["/", "/stats/pool.json"]) {
        const response = await context.request.get(origin + path, { maxRedirects: 0, timeout: 10000 });
        assert.equal(response.status(), 403);
      }
      phase = "viewer credentials";
      await context.addCookies(jar);
      for (const width of [1366, 390]) {
        phase = `${width}px signed view`;
        await verifyScreen(context, origin, width, delayed, network);
      }
    } finally {
      await browser.close();
    }
  } catch {
    console.error(`Private edge check failed during ${phase}.`);
    process.exitCode = 1;
  }
}
