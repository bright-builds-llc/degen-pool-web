import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
