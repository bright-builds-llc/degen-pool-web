import { expect, test } from "bun:test";
import { estimate, history, latestShares, sample, step } from "./feed";

test("one share at the synthetic target contributes the expected TH/s to the five-minute rate", () => {
  const th = 2 ** 49 / 1e12;
  expect(estimate(1, 300)).toBeCloseTo(th / 300, 8);
});
test("one-hour trend uses every accepted share in the last hour", () => {
  // Arrange
  const tick = 16;
  const latest = latestShares(0, tick)[0];
  const earlier = latestShares(0, tick - 240)[0];
  // Act
  const point = sample(0, tick);
  // Assert
  expect(point.trend).toBe(estimate(latest.id - earlier.id, 3600));
});
test("a new snapshot keeps the previous share identities and timestamps", () => {
  const previous = latestShares(0, 0);
  const current = latestShares(0, 1);
  expect(current).toContainEqual(previous[0]);
});
test("a week of samples is ordered and ends at the current sample", () => {
  // Arrange
  const tick = 31;
  // Act
  const points = history(0, tick, "7D");
  // Assert
  expect(points.at(-1)?.time).toBe(tick * step);
  expect(points.every((p, i) => Number.isFinite(p.rate) && (!i || points[i - 1].time < p.time))).toBe(
    true,
  );
});
test("longer ranges retain earlier timestamps when new shares arrive", () => {
  const old = history(0, 1, "24H");
  const current = history(0, 2, "24H");
  expect(current.slice(0, -1)).toEqual(old.slice(0, -1));
});
