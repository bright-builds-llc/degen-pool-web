import { expect, test } from "bun:test";
import { ordinaryDelayed, ordinaryEstimates, ordinaryIntervals, parseOrdinary } from "./ordinary";
import { parseHistory } from "./history";
import { parseSnapshot } from "./regtest";

const initial = {
  time: 1000,
  started: 1000,
  lastShare: 0,
  accepted: "0",
  difficulty: "0",
  best: "0",
  rate: null,
  trend: null,
  shares: null,
};
const first = { ...initial, time: 16_000, lastShare: 14_000, accepted: "1", difficulty: "2", best: "7" };
const second = { ...first, time: 31_000, lastShare: 21_000, accepted: "2", difficulty: "3" };
const feed = {
  version: 3,
  mode: "ordinary-solo",
  network: "regtest",
  samples: [initial, first, second],
};
const source = { mode: "ordinary-solo", network: "regtest" } as const;
const history = { ...source, version: 2, range: "1H", generatedAt: 31_000, points: [] };

test("two accepted shares at 2 then 1 count as two shares and three difficulty units", () => {
  // Arrange
  const snapshot = parseOrdinary(feed, "regtest", 31_000);
  // Act
  const intervals = ordinaryIntervals(snapshot);
  // Assert
  expect(intervals.map((row) => [row.accepted, row.work])).toEqual([
    ["1", "2"],
    ["1", "1"],
  ]);
  expect(snapshot.samples.at(-1)).toMatchObject({ accepted: "2", difficulty: "3" });
});
test("warm-up measures credited difficulty over observed seconds", () => {
  const rate = ordinaryEstimates(parseOrdinary(feed, "regtest", 31_000)).at(-1);
  expect(rate).toEqual({ time: 31_000, rate: (3 * 2 ** 32) / 30, warming: true, shares: null });
});
test("restored u64 totals retain an exact single-share change", () => {
  // Arrange
  const previous = {
    ...first,
    accepted: "9007199254740992",
    difficulty: "18446744073709551614",
    best: "18446744073709551615",
  };
  const current = {
    ...second,
    accepted: "9007199254740993",
    difficulty: "18446744073709551615",
    best: previous.best,
  };
  // Act
  const snapshot = parseOrdinary({ ...feed, samples: [previous, current] }, "regtest", 31_000);
  // Assert
  expect(snapshot.samples[1]).toEqual(current);
  expect(ordinaryIntervals(snapshot)[0]).toMatchObject({ accepted: "1", work: "1" });
  expect(ordinaryEstimates(snapshot)[0].rate).toBeCloseTo(2 ** 32 / 15);
});
test("precomputed rates survive a truncated recent sample list", () => {
  const latest = { ...second, rate: 123456.5, trend: 654321.5, shares: 1 };
  const snapshot = parseOrdinary({ ...feed, samples: [latest] }, "regtest", 31_000);
  expect(ordinaryEstimates(snapshot)).toEqual([
    { time: 31_000, rate: 123456.5, warming: false, shares: 1 },
  ]);
  expect(snapshot.samples[0].trend).toBe(654321.5);
});
test("zero work during an incomplete window remains unknown", () => {
  const samples = [initial, { ...initial, time: 16_000 }];
  expect(ordinaryEstimates(parseOrdinary({ ...feed, samples }, "regtest", 31_000))).toEqual([]);
});
test("a verified zero remains a measurement", () => {
  const samples = [{ ...initial, rate: 0, trend: 0, shares: 0 }];
  expect(ordinaryEstimates(parseOrdinary({ ...feed, samples }, "regtest", 31_000))[0].rate).toBe(0);
});
test("gaps over 35 seconds start a fresh segment", () => {
  const latest = { ...second, time: 51_001 };
  expect(parseOrdinary({ ...feed, samples: [first, latest] }, "regtest", 52_000).samples).toEqual([
    latest,
  ]);
});
test("timestamps over one second ahead of the local clock fail closed", () => {
  expect(() => parseOrdinary(feed, "regtest", 29_999)).toThrow();
});
test("an older archive retains its original timestamp", () => {
  expect(parseOrdinary(feed, "regtest", 1_800_000_000_000).samples.at(-1)?.time).toBe(31_000);
});
test("live readings become delayed after 60 seconds", () => {
  expect(ordinaryDelayed(60_000)).toBe(false);
  expect(ordinaryDelayed(60_001)).toBe(true);
});
test("unsafe integer encoding is rejected", () => {
  const samples = [{ ...first, difficulty: 9007199254740992 }];
  expect(() => parseOrdinary({ ...feed, samples }, "regtest", 31_000)).toThrow();
});
test("overflowing u64 strings are rejected", () => {
  const samples = [{ ...first, difficulty: "18446744073709551616" }];
  expect(() => parseOrdinary({ ...feed, samples }, "regtest", 31_000)).toThrow();
});
test("ordinary feeds cannot cross networks", () => {
  expect(() => parseOrdinary(feed, "mainnet", 31_000)).toThrow();
});
test("ordinary readers reject strict regtest data", () => {
  expect(() => parseOrdinary({ ...feed, mode: "strict" }, "regtest", 31_000)).toThrow();
});
test("strict readers reject ordinary data", () => {
  expect(() => parseSnapshot(feed, 31_000)).toThrow();
});
test("history is bound to the configured network", () => {
  expect(() => parseHistory(history, "1H", { mode: "ordinary-solo", network: "mainnet" })).toThrow();
});
test("history cannot cross between strict and ordinary modes", () => {
  expect(() => parseHistory(history, "1H")).toThrow();
  expect(() => parseHistory({ ...history, mode: "strict" }, "1H", source)).toThrow();
});
test("live responses accept at most 241 observations", () => {
  const samples = Array.from({ length: 242 }, (_, i) => ({ ...initial, time: 1000 + i * 15_000 }));
  expect(() => parseOrdinary({ ...feed, samples }, "regtest", 4_000_000)).toThrow();
});
