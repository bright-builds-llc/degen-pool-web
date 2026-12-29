import { expect, test } from "bun:test";
import { advanceEnergy, brightness, energyLevel } from "./energy";

test("higher synthetic hashrate moves the ripples farther in the same time", () => {
  const slow = advanceEnergy(energyLevel(124), 124, 1 / 30);
  const fast = advanceEnergy(energyLevel(151), 151, 1 / 30);
  expect(fast.travel).toBeGreaterThan(slow.travel);
});

test("the glow brightens with the five-minute estimate", () => {
  expect(brightness(energyLevel(151))).toBeGreaterThan(brightness(energyLevel(124)));
});

test("rates beyond the visual range stay bounded", () => {
  expect(energyLevel(0)).toBe(energyLevel(115));
  expect(energyLevel(1000)).toBe(energyLevel(160));
});

test("an abrupt rate increase fades in across frames", () => {
  // Arrange
  const initial = energyLevel(120);
  const target = energyLevel(155);
  // Act
  const first = advanceEnergy(initial, 155, 1 / 30);
  let level = first.level;
  for (let frame = 1; frame < 450; frame++) level = advanceEnergy(level, 155, 1 / 30).level;
  // Assert
  expect(first.level).toBeGreaterThan(initial);
  expect(first.level - initial).toBeLessThan(0.02);
  expect(level).toBeCloseTo(target, 1);
});

test("a long rendering stall cannot fast-forward the wave", () => {
  expect(advanceEnergy(0.5, 145, 30)).toEqual(advanceEnergy(0.5, 145, 0.1));
});
