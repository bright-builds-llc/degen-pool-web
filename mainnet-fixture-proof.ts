// Offline qualification only. Chrome receives every asset and response through
// interception, with a visible fixture banner and a clock tied to the capture.
import assert from "node:assert/strict";
import { constants } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { inspectDashboard } from "./edge-proof";
import { parseBundle } from "./src/edge";
import type { OrdinarySnapshot } from "./src/ordinary";

const origin = "https://fixture.invalid";
const banner = "OFFLINE FIXTURE · Simulated mainnet data";

async function loadFixture(path: string) {
  assert.ok(isAbsolute(path));
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    assert.ok(stat.isFile() && stat.uid === process.getuid?.() && !(stat.mode & 0o077));
    assert.ok(stat.size > 0 && stat.size <= 512 * 1024);
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(buffer);
    assert.equal(bytesRead, stat.size);
    // The marker is mandatory on disk and forbidden by the live wire parser.
    const envelope = JSON.parse(buffer.toString("utf8", 0, bytesRead));
    assert.deepEqual(Object.keys(envelope).sort(), ["bundle", "fixture"]);
    assert.equal(envelope.fixture, true);
    const raw = envelope.bundle;
    const end = raw["ordinary.json"].samples.at(-1).time;
    assert.ok(Number.isSafeInteger(end));
    const data = parseBundle(raw, end, "mainnet");
    assert.equal(data.snapshot.samples.length, 241);
    assert.ok(data.histories.size === 4 && data.snapshot.samples.at(-1)?.trend != null);
    return { raw, data };
  } finally {
    await file.close();
  }
}

type Fixture = Awaited<ReturnType<typeof loadFixture>>;

async function buildFixture(root: string) {
  const build = Bun.spawnSync(
    ["node_modules/.bin/vite", "build", "--mode", "ordinary-mainnet", "--outDir", root],
    { env: { ...process.env, VITE_POOL_BUNDLE: "private-mainnet" } },
  );
  assert.equal(build.exitCode, 0);
  const html = await readFile(join(root, "index.html"), "utf8");
  const label = `<aside role="note" style="position:fixed;inset:0 0 auto;z-index:9999;text-align:center;font:bold 14px/32px sans-serif;background:#ffc147;color:#101010;pointer-events:none">${banner}</aside>`;
  return html.replace('<div id="root">', `${label}<div style="padding-top:32px" id="root">`);
}

// Derive minute boundaries directly from the source clock. Check CSV columns,
// displayed counters and integer expected hashes against the original endpoints.
async function checkCsv(page: Page, snapshot: OrdinarySnapshot, minutes: boolean) {
  const link = page.getByRole("link", { name: "Download visible intervals as CSV" });
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  assert.equal(download.suggestedFilename(), `degen-mainnet-${minutes ? "minutes" : "samples"}.csv`);
  const csv = await readFile(await download.path(), "utf8");
  await download.delete();
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(
    lines.shift(),
    "network,from_utc,to_utc,accepted_shares,assigned_difficulty,expected_hashes",
  );
  const { samples } = snapshot;
  const ends = samples.slice(1).filter((sample, index) => {
    const next = samples[index + 2];
    return (
      !minutes || !next || Math.floor((sample.time - 1) / 60000) !== Math.floor((next.time - 1) / 60000)
    );
  });
  assert.equal(lines.length, ends.length);
  const displayed = await page
    .locator("tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) => Array.from(row.querySelectorAll("td"), (cell) => cell.textContent)),
    );
  assert.equal(displayed.length, ends.length);
  for (const [i, end] of ends.entries()) {
    const start = ends[i - 1] ?? samples[0];
    const from = new Date(start.time).toISOString();
    const to = new Date(end.time).toISOString();
    const shares = BigInt(end.accepted) - BigInt(start.accepted);
    const work = BigInt(end.difficulty) - BigInt(start.difficulty);
    assert.equal(lines[i], `mainnet,${from},${to},${shares},${work},${work << 32n}`);
    assert.deepEqual(displayed[i], [from.slice(11, 19), to.slice(11, 19), String(shares), String(work)]);
  }
}

async function exercise(browser: Browser, root: string, html: string, fixture: Fixture, width: number) {
  const { raw, data } = fixture;
  const context = await browser.newContext({
    viewport: { width, height: 940 },
    serviceWorkers: "block",
    offline: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const clock = new Date(data.generatedAt);
  await page.clock.install({ time: clock });
  let failed = false;
  let requests = 0;
  let payload = raw;
  let status = 200;
  let source = "live";
  page.on("pageerror", () => {
    failed = true;
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = await request.allHeaders();
    if (
      url.origin === origin &&
      !url.search &&
      request.method() === "GET" &&
      !headers.authorization &&
      !headers.cookie
    ) {
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (/^\/assets\/[\w-]+\.(css|js)$/.test(url.pathname))
        return route.fulfill({ path: join(root, url.pathname) });
      if (url.pathname === "/stats/pool.json") {
        requests++;
        return route.fulfill({
          status,
          headers: { "X-Stats-Source": source },
          json: status === 200 ? payload : {},
        });
      }
    }
    failed = true;
    return route.abort();
  });
  await page.goto(origin);
  await page.getByText(banner, { exact: true }).waitFor();
  await inspectDashboard(page, width, data, false);
  assert.equal(requests, 1);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  assert.equal(await button("1 min").getAttribute("aria-pressed"), "true");
  await checkCsv(page, data.snapshot, true);
  await button("Samples").click();
  await checkCsv(page, data.snapshot, false);
  if (width < 681) await button("Navigation").click();
  await button("Overview").click();
  const feed = page.getByTestId("feed-status");
  const accepted = page.getByTestId("accepted");
  const previous = await accepted.innerText();
  status = 403;
  await page.clock.fastForward(16_000);
  await feed.filter({ hasText: "Unavailable" }).waitFor();
  assert.equal(await accepted.innerText(), previous);
  status = 200;
  await page.clock.fastForward(46_000);
  await feed.filter({ hasText: "Data delayed" }).waitFor();
  await page.locator(".live.paused").waitFor();
  assert.equal(await accepted.innerText(), previous);
  async function rejectFreshLoad() {
    const before = requests;
    await page.reload();
    await feed.filter({ hasText: "Ordinary · Mainnet · Unavailable" }).waitFor();
    assert.equal(requests, before + 1);
    assert.equal(await accepted.count(), 0);
    assert.equal(await page.locator(".rate").count(), 0);
  }
  await rejectFreshLoad(); // The publication is now stale.
  await page.clock.setSystemTime(clock);
  payload = Object.fromEntries(
    Object.entries(raw).map(([name, file]) => [name, { ...(file as object), network: "regtest" }]),
  );
  await rejectFreshLoad();
  payload = { ...raw, "1H.json": { ...raw["1H.json"], network: "regtest" } };
  await rejectFreshLoad();
  payload = { ...raw, "7D.json": { ...raw["7D.json"], generatedAt: data.generatedAt + 1 } };
  await rejectFreshLoad();
  payload = { fixture: true, bundle: raw };
  await rejectFreshLoad();
  payload = { ...raw, extra: "unexpected" };
  await rejectFreshLoad();
  payload = raw;
  source = "archive";
  await rejectFreshLoad();
  source = "live";
  status = 403;
  await rejectFreshLoad();
  status = 200;
  await page.reload();
  await accepted.waitFor();
  assert.equal(await accepted.innerText(), previous);
  assert.equal(await feed.innerText(), "Ordinary · Mainnet");
  assert.equal(failed, false);
  await context.close();
  console.log(
    `Verified ${width}px offline fixture, both views, four ranges, minute and sample CSV, denial, stale data, network isolation and recovery.`,
  );
}

let phase = "private fixture validation";
try {
  const [path, ...extra] = process.argv.slice(2);
  assert.ok(path && !extra.length);
  const fixture = await loadFixture(path);
  phase = "isolated build";
  await mkdir("output", { recursive: true });
  const root = await mkdtemp("output/private-mainnet-");
  try {
    const html = await buildFixture(root);
    phase = "local Chrome startup";
    const browser = await chromium.launch({
      channel: "chrome",
      args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    try {
      for (const width of [1366, 390]) {
        phase = `${width}px offline checks`;
        await exercise(browser, root, html, fixture, width);
      }
    } finally {
      await browser.close();
    }
  } finally {
    await rm(root, { recursive: true });
  }
} catch {
  console.error(`Mainnet fixture proof failed during ${phase}.`);
  process.exitCode = 1;
}
