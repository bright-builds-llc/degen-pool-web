import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareArchive } from "./aws-rehearsal-proof";

const source = { network: "regtest", mode: "ordinary-solo" };
const started = 1_000_000;
const samples = Array.from({ length: 31 }, (_, i) => {
  const accepted = Number(i >= 15) + Number(i >= 25);
  const difficulty = accepted ? accepted + 1 : 0;
  const time = started + i * 15_000;
  return {
    time,
    started,
    accepted: String(accepted),
    difficulty: String(difficulty),
    best: accepted ? "4" : "0",
    lastShare: accepted === 0 ? 0 : started + (accepted === 1 ? 15 : 25) * 15_000,
    rate: i < 20 ? null : (difficulty * 2 ** 32) / 300,
    trend: null,
    shares: null,
  };
});
const live = { ...source, version: 3, samples };
const latest = samples[30];
const point = { time: latest.time, rate: latest.rate, trend: null, shares: null, segment: started };
const history = { ...source, version: 2, generatedAt: latest.time, points: [point] };
let dir: string;
function replace(name: string, data: unknown) {
  return writeFile(join(dir, name), JSON.stringify(data), { mode: 0o600 });
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "proof-tests-"));
  await replace("ordinary.json", live);
  for (const range of ["1H", "6H", "24H", "7D"]) await replace(`${range}.json`, { ...history, range });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test("archive reads remain frozen after the staging directory is removed", async () => {
  // Arrange
  const archive = await prepareArchive(dir, "retarget");
  // Act
  await replace("ordinary.json", {});
  // Assert
  const maybeFile = await archive.read("/stats/ordinary.json");
  expect(maybeFile && JSON.parse(maybeFile)).toEqual(live);
  expect(await archive.read("/stats/history/7D.json")).toBeDefined();
  expect(await archive.read("/stats/unknown.json")).toBeUndefined();
});

test("a history field that the web reader would discard fails publication proof", async () => {
  await replace("7D.json", {
    ...history,
    range: "7D",
    points: [{ ...point, worker: "synthetic-only" }],
  });
  await expect(prepareArchive(dir, "retarget")).rejects.toThrow();
});

test("unexpected ordinary counters fail publication proof", async () => {
  await replace("ordinary.json", {
    ...live,
    samples: [...samples.slice(0, -1), { ...latest, instance: "synthetic-only" }],
  });
  await expect(prepareArchive(dir, "retarget")).rejects.toThrow();
});

test("a different network cannot masquerade as regtest", async () => {
  await replace("ordinary.json", { ...live, network: "mainnet" });
  await expect(prepareArchive(dir, "retarget")).rejects.toThrow();
});

test("a history file from another publication fails proof", async () => {
  await replace("24H.json", { ...history, range: "24H", generatedAt: latest.time + 1 });
  await expect(prepareArchive(dir, "retarget")).rejects.toThrow();
});

test("the rate is independently checked against credited difficulty", async () => {
  await replace("ordinary.json", {
    ...live,
    samples: [...samples.slice(0, -1), { ...latest, rate: 2 ** 32 / 300 }],
  });
  await expect(prepareArchive(dir, "retarget")).rejects.toThrow();
});

// 240 intervals fall just short of an hour. The only share arrives before
// the first retained v3 row, so the final five minutes measure zero.
const interval = 14_950;
const observations = Array.from({ length: 242 }, (_, i) => ({
  time: started + i * interval,
  started,
  lastShare: i ? started + interval : 0,
  accepted: i ? "1" : "0",
  difficulty: i ? "2" : "0",
  best: i ? "4" : "0",
}));
const full = observations.map((row, i) => ({
  ...row,
  rate: i < 21 ? null : i === 21 ? (2 * 2 ** 32 * 1000) / (21 * interval) : 0,
  trend: i < 241 ? null : (2 * 2 ** 32 * 1000) / (241 * interval),
  shares: i < 241 ? null : 1,
}));
async function hourFixture() {
  await replace("observations.json", observations);
  await replace("ordinary.json", { ...live, samples: full.slice(-241) });
  const generatedAt = full[241].time;
  for (const [range, hours] of Object.entries({ "1H": 1, "6H": 6, "24H": 24, "7D": 168 })) {
    const points = [];
    for (let i = 360; i >= 0; i--) {
      const lower = generatedAt - i * hours * 10000;
      const upper = lower + hours * 10000;
      const row = full.findLast((sample) => sample.time >= lower && sample.time < upper);
      if (row)
        points.push({
          time: row.time,
          rate: row.rate,
          trend: row.trend,
          shares: row.shares,
          segment: started,
        });
    }
    await replace(`${range}.json`, { ...history, generatedAt, range, points });
  }
}

test("hour validates the original baseline outside the live suffix without publishing it", async () => {
  // Arrange
  await hourFixture();
  // Act
  const archive = await prepareArchive(dir, "hour");
  // Assert
  expect(archive.end.shares).toBe(1);
  expect(archive.end.trend).toBe(full[241].trend);
  expect(archive.liveRate).toBe(0);
  expect(archive.deltas).toEqual([]);
  expect(archive.intervals).toHaveLength(240);
  expect(await archive.read("/stats/observations.json")).toBeUndefined();
});

test("a partial hour cannot use the oldest retained observation as the baseline", async () => {
  await hourFixture();
  await replace("observations.json", observations.slice(1));
  await expect(prepareArchive(dir, "hour")).rejects.toThrow();
});

test("hour refuses extra fields even outside the live suffix", async () => {
  await hourFixture();
  await replace("observations.json", [
    { ...observations[0], instance: "fixture" },
    ...observations.slice(1),
  ]);
  await expect(prepareArchive(dir, "hour")).rejects.toThrow();
});

test("hour rejects assigned work outside the tested range", async () => {
  await hourFixture();
  const altered = observations.map((row) => ({ ...row, difficulty: row.accepted === "0" ? "0" : "3" }));
  await replace("observations.json", altered);
  await expect(prepareArchive(dir, "hour")).rejects.toThrow();
});

test("hour rejects a forged intermediate five-minute rate", async () => {
  await hourFixture();
  const altered = full.slice(-241);
  altered[30] = { ...altered[30], rate: 1 };
  await replace("ordinary.json", { ...live, samples: altered });
  await expect(prepareArchive(dir, "hour")).rejects.toThrow();
});

test("hour rejects an omitted history interval even with an intact final reading", async () => {
  await hourFixture();
  const name = "1H.json";
  const payload = JSON.parse(await readFile(join(dir, name), "utf8"));
  payload.points.splice(1, 1);
  await replace(name, payload);
  await expect(prepareArchive(dir, "hour")).rejects.toThrow();
});
