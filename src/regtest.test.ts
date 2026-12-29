import { expect, test } from "bun:test";
import { parseSnapshot, estimates, axisUnit, type Snapshot } from "./regtest";

const baseline = { time: 1_000, started: 1_000, accepted: 0, difficulty: 0, best: 0, lastShare: 0 };
const accepted = { ...baseline, time: 3_000, accepted: 1, difficulty: 1, best: 4, lastShare: 2_000 };
const feed: Snapshot = { version: 1, network: "regtest", mode: "strict", samples: [baseline, accepted] };

test("the first accepted work uses the observed partial interval", () => {
  const point = estimates(feed)[0];
  expect(point).toEqual({ time: 3000, rate: 2 ** 31, shares: 1, warming: true });
});
test("an incomplete empty window does not report zero hashrate", () => {
  expect(estimates({ ...feed, samples: [baseline, { ...baseline, time: 3000 }] })).toEqual([]);
});
test("the five-minute window expires older accepted work", () => {
  // Arrange
  const samples = Array.from({ length: 151 }, (_, i) => ({ ...accepted, time: 3000 + i * 2000 }));
  // Act
  const point = estimates({ ...feed, samples: [baseline, ...samples] }).at(-1);
  // Assert
  expect(point).toEqual({ time: 303000, rate: 0, shares: 0, warming: false });
});
test("one difficulty unit over 60 seconds maps to a readable scale", () => {
  expect(axisUnit(2 ** 32 / 60)).toEqual({ unit: "MH/s", divisor: 1e6 });
});
test("a counter decrease starts a new segment", () => {
  const reset = { ...baseline, time: 5000 };
  expect(parseSnapshot({ ...feed, samples: [accepted, reset] }, 5000).samples).toEqual([reset]);
});
test("a pool restart breaks the series even when counters were restored", () => {
  const restart = { ...accepted, time: 5000, started: 4000 };
  expect(parseSnapshot({ ...feed, samples: [accepted, restart] }, 5000).samples).toEqual([restart]);
});
test("recovery never bridges gaps longer than ten seconds", () => {
  const resumed = { ...accepted, time: 14000 };
  expect(parseSnapshot({ ...feed, samples: [accepted, resumed] }, 14000).samples).toEqual([resumed]);
});
test("a testing bypass cannot become a hashrate", () => {
  expect(() => parseSnapshot({ ...feed, mode: "bypass" }, 3000)).toThrow();
});
test("the local build rejects mainnet", () => {
  expect(() => parseSnapshot({ ...feed, network: "mainnet" }, 3000)).toThrow();
});
test("malformed samples cannot become public readings", () => {
  expect(() => parseSnapshot({ ...feed, samples: [{ ...accepted, difficulty: -1 }] }, 3000)).toThrow();
});
