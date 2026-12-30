import { expect, test } from "bun:test";
import { activityCsv, minuteIntervals } from "./ordinary-rows";
import { parseOrdinary } from "./ordinary";

function sample(time: number, accepted: string, difficulty: string) {
  return {
    time,
    accepted,
    difficulty,
    started: 1,
    best: "7",
    lastShare: 1,
    rate: null,
    trend: null,
    shares: null,
  };
}
function feed(...samples: ReturnType<typeof sample>[]) {
  return parseOrdinary(
    { version: 3, network: "regtest", mode: "ordinary-solo", samples },
    "regtest",
    180000,
  );
}

test("credit a change ending on the minute boundary exactly once", () => {
  // Arrange
  const snapshot = feed(
    sample(30001, "1", "2"),
    sample(45002, "2", "4"),
    sample(60000, "3", "5"),
    sample(75001, "3", "5"),
  );
  // Act
  const intervals = minuteIntervals(snapshot);
  // Assert
  expect(intervals).toEqual([
    { from: 30001, to: 60000, accepted: "2", work: "3" },
    { from: 60000, to: 75001, accepted: "0", work: "0" },
  ]);
});

test("keep an indivisible interval straddling the minute in the ending bucket", () => {
  const snapshot = feed(sample(59000, "1", "2"), sample(74000, "2", "3"), sample(89000, "3", "5"));
  expect(minuteIntervals(snapshot)).toEqual([{ from: 59000, to: 89000, accepted: "2", work: "3" }]);
});

test("never attribute work across a gap", () => {
  const snapshot = feed(sample(1000, "1", "2"), sample(40000, "3", "5"), sample(55000, "4", "6"));
  expect(minuteIntervals(snapshot)).toEqual([{ from: 40000, to: 55000, accepted: "1", work: "1" }]);
});

test("an isolated baseline supplies no activity", () => {
  expect(minuteIntervals(feed(sample(15000, "1", "2")))).toEqual([]);
});

test("preserve assigned work and exact expected hashes beyond the safe integer limit", () => {
  // Arrange
  const snapshot = feed(
    sample(1000, "1", "2"),
    sample(16000, "2", "9007199254740994"),
    sample(31000, "3", "9007199254740995"),
  );
  // Act
  const csv = activityCsv(snapshot.network, minuteIntervals(snapshot));
  // Assert
  expect(csv).toBe(
    "network,from_utc,to_utc,accepted_shares,assigned_difficulty,expected_hashes\r\n" +
      "regtest,1970-01-01T00:00:01.000Z,1970-01-01T00:00:31.000Z,2,9007199254740993,38685626227668137885564928\r\n",
  );
});
