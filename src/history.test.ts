import { expect, test } from "bun:test";
import {
  historyX,
  maybeFitReadings,
  maybeInitialRange,
  nearestIndex,
  parseHistory,
  segments,
} from "./history";

const first = { time: 1_000, rate: 0, trend: null, shares: null, segment: 1 };
const second = { time: 901_000, rate: 45, trend: 20, shares: 3, segment: 1 };
const last = { time: 3_601_000, rate: 90, trend: 60, shares: 6, segment: 2 };
const payload = {
  version: 2,
  network: "regtest",
  mode: "strict",
  range: "1H",
  generatedAt: last.time,
  points: [first, second, last],
};

test("the archive opens only when an allowed period is requested", () => {
  expect(maybeInitialRange("?range=1H&view=ambient")).toBe("1H");
  expect(maybeInitialRange("?range=1M")).toBeUndefined();
  expect(maybeInitialRange("?range=../v1")).toBeUndefined();
  expect(maybeInitialRange("")).toBeUndefined();
});
test("the horizontal scale reflects elapsed time even with sparse observations", () => {
  const archive = parseHistory(payload, "1H");
  expect(historyX(archive, second.time)).toBe(25);
});
test("the readout snaps to an actual observation", () => {
  const archive = parseHistory(payload, "1H");
  expect(nearestIndex(archive, 0.7)).toBe(2);
});
test("an interruption separates two measured runs", () => {
  const archive = parseHistory(payload, "1H");
  expect(segments(archive, "rate")).toEqual([
    [
      { x: 0, value: 0 },
      { x: 25, value: 45 },
    ],
    [{ x: 100, value: 90 }],
  ]);
});
test("nulls in one curve leave the other intact", () => {
  // Arrange
  const start = { ...first, trend: 10 };
  const middle = { ...second, rate: null };
  const end = { ...last, segment: 1 };
  // Act
  const history = parseHistory({ ...payload, points: [start, middle, end] }, "1H");
  // Assert
  expect(segments(history, "rate")).toHaveLength(2);
  expect(segments(history, "trend")[0]).toHaveLength(3);
});
test("a measured zero stays distinct from an incomplete window", () => {
  const history = parseHistory({ ...payload, points: [first] }, "1H");
  expect(segments(history, "rate")).toEqual([[{ x: 0, value: 0 }]]);
  expect(segments(history, "trend")).toEqual([]);
});
test("a cold archive can contain no samples", () => {
  expect(parseHistory({ ...payload, points: [] }, "1H").points).toEqual([]);
});
test("the history request cannot cross networks", () => {
  expect(() => parseHistory({ ...payload, network: "mainnet" }, "1H")).toThrow();
});
test("history rejects relaxed difficulty checks", () => {
  expect(() => parseHistory({ ...payload, mode: "bypass" }, "1H")).toThrow();
});
test("an unrelated response cannot populate a selected range", () => {
  expect(() => parseHistory(payload, "6H")).toThrow();
});
test("reordered observations cannot create a backwards line", () => {
  expect(() => parseHistory({ ...payload, points: [second, first] }, "1H")).toThrow();
});
test("a timestamp cannot precede the requested interval", () => {
  expect(() => parseHistory({ ...payload, points: [{ ...first, time: 999 }] }, "1H")).toThrow();
});
test("a non-finite measurement cannot reach the SVG", () => {
  expect(() => parseHistory({ ...payload, points: [{ ...first, rate: Infinity }] }, "1H")).toThrow();
});
test("the response is capped at 361 distinct timestamps", () => {
  // Arrange
  const points = Array.from({ length: 362 }, (_, i) => ({ ...first, time: first.time + i * 1_000 }));
  // Act
  const accepted = parseHistory({ ...payload, points: points.slice(0, 361) }, "1H");
  // Assert
  expect(accepted.points).toHaveLength(361);
  expect(() => parseHistory({ ...payload, points }, "1H")).toThrow();
});
test("fitting sparse data trims empty edges and retains the interruption", () => {
  const blank = { ...first, rate: null, trend: null };
  const data = parseHistory({ ...payload, points: [blank, second, last] }, "1H");
  const fitted = maybeFitReadings(data);
  if (!fitted) throw Error("Expected fitted history");
  expect(historyX(fitted, second.time)).toBe(0);
  expect(historyX(fitted, last.time)).toBe(100);
  expect(segments(fitted, "rate")).toHaveLength(2);
});
test("a single measurement remains a point on the full time axis", () => {
  expect(maybeFitReadings(parseHistory({ ...payload, points: [last] }, "1H"))).toBeUndefined();
});
