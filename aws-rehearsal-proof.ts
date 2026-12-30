import assert from "node:assert/strict";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { serveDashboard } from "./local-pool";
import { captureOrdinary, ordinaryReader } from "./ordinary-reader";
import { type HistoryPoint, parseHistory, rangeDuration } from "./src/history";
import { parseOrdinary, type OrdinarySnapshot } from "./src/ordinary";

const periods = ["1H", "6H", "24H", "7D"] as const;
const source = { network: "regtest", mode: "ordinary-solo" } as const;
type Scenario = "retarget" | "week" | "hour";
type Period = (typeof periods)[number];
type Sample = OrdinarySnapshot["samples"][number];

async function readBlob(directory: string, name: string): Promise<unknown> {
  const file = await open(
    join(directory, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 256 * 1024) throw Error("Invalid aggregate file");
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(buffer);
    if (bytesRead !== stat.size) throw Error("Incomplete aggregate file");
    return JSON.parse(buffer.toString("utf8", 0, bytesRead));
  } finally {
    await file.close();
  }
}

// Never use the oldest retained v3 row as an hour baseline. Jitter can put
// the most recent observation at or before the window boundary outside v3.
function maybeObservedWindow(rows: Sample[], end: Sample, span: number) {
  const base = rows.findLast((row) => row.time <= end.time - span);
  if (!base) return undefined;
  const work = BigInt(end.difficulty) - BigInt(base.difficulty);
  const shares = BigInt(end.accepted) - BigInt(base.accepted);
  assert.ok(work >= 0n && work <= BigInt(Number.MAX_SAFE_INTEGER));
  return { rate: (Number(work) * 2 ** 32 * 1000) / (end.time - base.time), shares: Number(shares) };
}

function verifyHour(input: unknown, live: Sample[]) {
  assert.ok(Array.isArray(input) && input.length >= 241);
  const now = Date.now();
  const rows: Sample[] = [];
  for (const raw of input) {
    assert.ok(raw && typeof raw === "object" && !Array.isArray(raw) && Object.keys(raw).length === 6);
    const row = { ...raw, rate: null, trend: null, shares: null };
    const previous = rows.at(-1);
    // Validate adjacent rows with the shipped parser, including canonical u64
    // encodings, clocks and monotonic counters. A split segment fails this run.
    const pair = previous ? [previous, row] : [row];
    const { samples } = parseOrdinary({ version: 3, ...source, samples: pair }, "regtest", now);
    assert.equal(samples.length, pair.length);
    const current = samples[samples.length - 1];
    if (previous) {
      const count = BigInt(current.accepted) - BigInt(previous.accepted);
      const work = BigInt(current.difficulty) - BigInt(previous.difficulty);
      assert.ok(work >= count && work <= 2n * count);
      if (count === 0n) {
        assert.equal(current.lastShare, previous.lastShare);
        assert.equal(current.best, previous.best);
      } else assert.ok(current.lastShare > 0);
    } else assert.equal(current.accepted, "0");
    const maybeShort = maybeObservedWindow(rows, current, 300_000);
    const maybeLong = maybeObservedWindow(rows, current, 3_600_000);
    rows.push({
      ...current,
      rate: maybeShort?.rate ?? null,
      trend: maybeLong?.rate ?? null,
      shares: maybeLong?.shares ?? null,
    });
  }
  const end = rows[rows.length - 1];
  assert.ok(end.time - rows[0].time >= 3_600_000 && BigInt(end.accepted) > 0n);
  assert.ok(isDeepStrictEqual(live, rows.slice(-241)), "Source and published measurements disagree");
  return rows;
}

function expectedHistory(rows: Sample[], range: Period) {
  const span = rangeDuration(range);
  const start = rows[rows.length - 1].time - span;
  const bins = new Map<number, HistoryPoint>();
  for (const { time, rate, trend, shares } of rows) {
    if (time < start) continue;
    const bin = Math.floor((time - start) / (span / 360));
    // Earlier complete readings outrank newer incomplete ones in the same bin.
    if (rate === null && bins.get(bin)?.rate != null) continue;
    bins.set(bin, { time, rate, trend, shares, segment: rows[0].time });
  }
  return [...bins.values()];
}

// Use the actual baseline timestamp, including any jitter in the retarget run.
function verifyWindow(samples: Sample[], span: number, field: "rate" | "trend") {
  const end = samples[samples.length - 1];
  const maybeReading = maybeObservedWindow(samples, end, span);
  if (!maybeReading && field === "rate") {
    assert.equal(end.rate, null);
    return;
  }
  assert.ok(maybeReading && maybeReading.rate > 0);
  assert.equal(end[field], maybeReading.rate);
  if (field === "trend") assert.equal(end.shares, maybeReading.shares);
}

function activity(samples: Sample[], scenario: Scenario) {
  if (scenario !== "retarget") assert.equal(samples.length, 241);
  else assert.ok(samples.length >= 3 && samples.length <= 241);
  if (scenario !== "hour") verifyWindow(samples, 300_000, "rate");
  const intervals = samples.slice(1).map((sample, i) => {
    const accepted = BigInt(sample.accepted) - BigInt(samples[i].accepted);
    const work = BigInt(sample.difficulty) - BigInt(samples[i].difficulty);
    return [String(accepted), String(work)];
  });
  const deltas = intervals.filter(([count]) => count !== "0");
  if (scenario === "retarget") {
    assert.equal(samples[0].accepted, "0");
    assert.equal(samples[0].difficulty, "0");
    assert.deepEqual(deltas, [
      ["1", "2"],
      ["1", "1"],
    ]);
  } else if (scenario === "week") {
    verifyWindow(samples, 3_600_000, "trend");
  }
  return { deltas, intervals };
}

/** Validate a flat, downloaded publication before staging only its five aggregate projections. */
export async function prepareArchive(directory: string, scenario: Scenario) {
  if (!(await lstat(directory)).isDirectory()) throw Error("Expected a directory");
  const raw = await readBlob(directory, "ordinary.json");
  const live = parseOrdinary(raw, "regtest", Date.now());
  assert.ok(isDeepStrictEqual(raw, live), "Unexpected fields or a mixed segment");
  const maybeRows =
    scenario === "hour"
      ? verifyHour(await readBlob(directory, "observations.json"), live.samples)
      : undefined;
  const { deltas, intervals } = activity(live.samples, scenario);
  const end = live.samples[live.samples.length - 1];
  const root = await mkdtemp(join(tmpdir(), "dashboard-proof-"));
  try {
    const files = join(root, "collector-regtest", "snapshots");
    await mkdir(files, { recursive: true, mode: 0o700 });
    const stage = (name: string, value: unknown) =>
      writeFile(join(files, name), JSON.stringify(value), { flag: "wx", mode: 0o600 });
    const counts = new Map<Period, { rate: number; trend: number }>();
    await stage("ordinary.json", live);
    for (const range of periods) {
      const name = `${range}.json`;
      const input = await readBlob(directory, name);
      const history = parseHistory(input, range, source);
      const payload = { version: 2, ...source, ...history };
      // The normal reader projects away extra fields. A publication containing any must fail proof.
      assert.ok(isDeepStrictEqual(input, payload), "Unexpected history fields");
      assert.equal(history.generatedAt, end.time);
      const latest = history.points.at(-1);
      assert.ok(latest);
      for (const key of ["time", "rate", "trend", "shares"] as const)
        assert.equal(latest[key], end[key]);
      if (maybeRows)
        assert.ok(
          isDeepStrictEqual(history.points, expectedHistory(maybeRows, range)),
          "Published history differs from original observations",
        );
      if (scenario === "week") {
        const first = history.points[0];
        const span = rangeDuration(range);
        assert.ok(latest.time - first.time >= span - span / 360);
        // The week fixture uses fifteen-second observations and at most 360 bins.
        assert.equal(history.points.length, Math.min(360, span / 15_000) + 1);
        assert.ok(history.points.every((p) => p.segment === first.segment));
      }
      counts.set(range, {
        rate: history.points.filter((p) => p.rate !== null).length,
        trend: history.points.filter((p) => p.trend !== null).length,
      });
      await stage(name, payload);
    }
    const read = await captureOrdinary(ordinaryReader(root, "regtest"));
    const liveRate =
      end.rate ??
      (Number(BigInt(end.difficulty) - BigInt(live.samples[0].difficulty)) * 2 ** 32 * 1000) /
        (end.time - live.samples[0].time);
    return { read, deltas, end, counts, liveRate, intervals, scenario };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
type Archive = Awaited<ReturnType<typeof prepareArchive>>;

function verifyReading(display: string, expected: number | null) {
  if (expected === null) return assert.equal(display.trim().split(/\s+/)[0], "—");
  const units: Record<string, number> = {
    "H/s": 1,
    "kH/s": 1e3,
    "MH/s": 1e6,
    "GH/s": 1e9,
    "TH/s": 1e12,
  };
  const [value, unit] = display.trim().split(/\s+/);
  assert.ok(Object.hasOwn(units, unit));
  const scaled = expected / units[unit];
  assert.equal(value, scaled > 0 && scaled < 0.01 ? "<0.01" : scaled.toFixed(2));
}

async function verifyPeriod(page: Page, range: Period, { end, counts }: Archive) {
  await page.getByRole("button", { name: range, exact: true }).click();
  const panel = page.getByTestId("history-panel");
  await panel.getByText(`Historical hashrate · ${range}`, { exact: true }).waitFor();
  verifyReading(await panel.locator(".rate").innerText(), end.rate);
  const summary = await panel.locator(".archive-summary b").allInnerTexts();
  verifyReading(summary[0], end.trend);
  assert.equal(summary[1], end.shares?.toLocaleString("en-US") ?? "—");
  // A flat curve has zero geometric height. Count rendered observations instead.
  for (const key of ["rate", "trend"] as const) {
    const total = await panel
      .locator(`[data-series="${key}"]`)
      .evaluateAll((nodes) =>
        nodes.reduce(
          (n, node) => n + (node instanceof SVGPolylineElement ? node.points.numberOfItems : 1),
          0,
        ),
      );
    assert.equal(total, counts.get(range)?.[key]);
  }
}

async function verifyScreen(browser: Browser, url: URL, archive: Archive, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 940 }, serviceWorkers: "block" });
  page.setDefaultTimeout(7000);
  let failed = false;
  page.on("pageerror", () => {
    failed = true;
  });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === url.origin) return route.continue();
    failed = true;
    return route.abort();
  });
  const seen = new Set<string>();
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith("/stats/")) return;
    if (!response.ok() || response.headers()["x-stats-source"] !== "archive") failed = true;
    seen.add(path);
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const navigate = async (name: string) => {
    if (width < 681) await button("Navigation").click();
    await button(name).click();
  };
  const checkWidth = async () =>
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  const { end, deltas } = archive;
  await page.goto(url.href);
  await page.getByTestId("feed-status").filter({ hasText: "Saved ordinary · Regtest" }).waitFor();
  for (const view of ["Overview", "Ambient"]) {
    await navigate(view);
    for (const key of ["accepted", "difficulty", "best"] as const)
      assert.equal(await page.getByTestId(key).innerText(), end[key]);
    verifyReading(await page.locator(".rate").innerText(), archive.liveRate);
    verifyReading(await page.getByTestId("ordinary-trend").innerText(), end.trend);
    assert.equal(await page.getByTestId("ordinary-shares").innerText(), String(end.shares ?? "—"));
    await checkWidth();
    for (const period of periods) {
      await verifyPeriod(page, period, archive);
      await checkWidth();
    }
    await button("Latest").click();
  }
  await navigate("Activity");
  if (deltas.length) await page.getByTestId("work-interval").first().waitFor();
  else await page.getByText("No accepted work intervals recorded yet.", { exact: true }).waitFor();
  const checkRows = async (rows: string[][]) => {
    assert.deepEqual(
      await page.getByTestId("accepted-delta").allTextContents(),
      rows.map((row) => row[0]),
    );
    assert.deepEqual(
      await page.getByTestId("work-delta").allTextContents(),
      rows.map((row) => row[1]),
    );
  };
  await checkRows(deltas);
  if (archive.scenario === "hour") {
    await button("All intervals").click();
    await checkRows(archive.intervals);
  }
  await checkWidth();
  assert.equal(seen.size, 5);
  assert.equal(failed, false);
  await page.close();
  console.log(`Verified ${width}px Overview, Ambient, four history ranges and Activity.`);
}

async function run(archive: Archive) {
  const server = serveDashboard(0, "archive", "output/aws-rehearsal", archive.read);
  try {
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      for (const width of [1366, 390]) await verifyScreen(browser, server.url, archive, width);
    } finally {
      await browser.close();
    }
  } finally {
    server.stop(true);
  }
}

if (import.meta.main) {
  const [directory, scenario, ...extra] = process.argv.slice(2);
  if (
    !directory ||
    extra.length ||
    (scenario !== "retarget" && scenario !== "week" && scenario !== "hour")
  ) {
    console.error("Usage: bun aws-rehearsal-proof.ts DIRECTORY retarget|week|hour");
    process.exitCode = 1;
  } else {
    let phase = "archive validation";
    try {
      const archive = await prepareArchive(directory, scenario);
      phase = "local browser verification";
      await run(archive);
    } catch {
      // Parser errors and browser diagnostics can include private paths or rejected input.
      console.error(`Rehearsal failed during ${phase}.`);
      process.exitCode = 1;
    }
  }
}
