import { expect, test } from "bun:test";
import { readCounters } from "./local-pool";

const response = [
  "# TYPE shares_accepted_total counter",
  "start_time_seconds 1700000000",
  "shares_accepted_total 2",
  "accepted_difficulty_total 2",
  "shares_rejected_total 1",
  "best_share 7",
  "last_update_seconds 1700000030",
  'worker_last_share_at{btcaddress="test-private",workername="test-miner"} 1700000030',
  'coinbase_output{index="0",address="test-private"} 1000000',
].join("\n");

test("only expected aggregate fields leave the collector, with millisecond timestamps", () => {
  const sample = readCounters(response, 1700000033000);
  expect(sample).toEqual({
    time: 1700000033000,
    started: 1700000000000,
    accepted: 2,
    difficulty: 2,
    best: 7,
    lastShare: 1700000030000,
  });
});
test("the rejected low-share control is required", () => {
  expect(() =>
    readCounters(response.replace("rejected_total 1", "rejected_total 0"), Date.now()),
  ).toThrow();
});
test("a repeated aggregate in the source is ambiguous", () => {
  expect(() => readCounters(`${response}\nbest_share 123`, Date.now())).toThrow();
});
test("missing counters fail instead of manufacturing zeroes", () => {
  expect(() => readCounters(response.replace("best_share", "missing"), Date.now())).toThrow();
});
test("a different assigned difficulty cannot pass the strict control", () => {
  expect(() =>
    readCounters(response.replace("difficulty_total 2", "difficulty_total 4"), Date.now()),
  ).toThrow();
});
