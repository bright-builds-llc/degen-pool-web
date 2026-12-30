import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, chmodSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureOrdinary, ordinaryReader } from "./ordinary-reader";

const time = Date.now();
const envelope = { network: "regtest", mode: "ordinary-solo" };
const row = {
  started: time - 1000,
  time,
  lastShare: time,
  accepted: "9007199254740993",
  difficulty: "18014398509481986",
  best: "2048",
  rate: null,
  trend: null,
  shares: null,
};
const live = { ...envelope, version: 3, samples: [row] };
const endpoint = "/stats/ordinary.json";
let root: string;
let folder: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ordinary-"));
  folder = join(root, "collector-regtest", "snapshots");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("only explicit dashboard routes exist", async () => {
  const read = ordinaryReader(root, "regtest");
  expect(await read("/stats/regtest.json")).toBeUndefined();
  expect(await read("/stats/ordinary-v1.json")).toBeUndefined();
  expect(await read("/stats/history/../ordinary.json")).toBeUndefined();
  expect(await read("/stats/history.sqlite")).toBeUndefined();
});
test("preserve exact large counters without passing private metadata", async () => {
  writeFileSync(join(folder, "ordinary.json"), JSON.stringify(live), { mode: 0o600 });
  const data = await ordinaryReader(root, "regtest")(endpoint);
  expect(data && JSON.parse(data)).toEqual(live);
});
test("a mismatched network cannot be relabeled by the server", async () => {
  writeFileSync(join(folder, "ordinary.json"), JSON.stringify({ ...live, network: "mainnet" }), {
    mode: 0o600,
  });
  await expect(ordinaryReader(root, "regtest")(endpoint)).rejects.toThrow();
});
test("reject a symlink in place of an aggregate file", async () => {
  const other = join(root, "ordinary-v1.json");
  writeFileSync(other, JSON.stringify(live), { mode: 0o600 });
  symlinkSync(other, join(folder, "ordinary.json"));
  await expect(ordinaryReader(root, "regtest")(endpoint)).rejects.toThrow();
});
test("refuse a world-readable source directory", async () => {
  chmodSync(folder, 0o755);
  await expect(ordinaryReader(root, "regtest")(endpoint)).rejects.toThrow("private");
});
test("history requests project only the matching range and allowed fields", async () => {
  const point = { time, segment: 1, rate: 100, trend: null, shares: null };
  const data = { ...envelope, version: 2, range: "1H", points: [point], generatedAt: time };
  const file = join(folder, "1H.json");
  writeFileSync(
    file,
    JSON.stringify({ ...data, instance: "private", points: [{ ...point, worker: "private" }] }),
    { mode: 0o600 },
  );
  const read = ordinaryReader(root, "regtest");
  const result = await read("/stats/history/1H.json");
  expect(result && JSON.parse(result)).toEqual(data);
  writeFileSync(file, JSON.stringify({ ...data, range: "7D" }));
  await expect(read("/stats/history/1H.json")).rejects.toThrow();
});

test("archive captures all five files at one timestamp", async () => {
  // Arrange
  let timestamp = time;
  const read = async (path: string) =>
    JSON.stringify(path === endpoint ? live : { generatedAt: timestamp });
  // Act
  const archive = await captureOrdinary(read);
  timestamp++;
  // Assert
  expect(await archive("/stats/history/1H.json")).toEqual(JSON.stringify({ generatedAt: time }));
  expect(await archive("/stats/ordinary-v1.json")).toBeUndefined();
  await expect(captureOrdinary(read)).rejects.toThrow("changed during capture");
});
