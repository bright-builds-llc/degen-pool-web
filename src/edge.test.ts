import { expect, test } from "bun:test";
import { parseBundle } from "./edge";

const source = { mode: "ordinary-solo", network: "regtest" } as const;
const reading = { time: 16_000, rate: null, shares: null, trend: null };
const sample = {
  ...reading,
  started: 1000,
  lastShare: 0,
  accepted: "0",
  difficulty: "0",
  best: "0",
};
const live = { version: 3 as const, ...source, samples: [sample] };
const history = (range: string) => ({
  version: 2,
  ...source,
  range,
  generatedAt: reading.time,
  points: [{ ...reading, segment: 1000 }],
});
const publication = {
  "ordinary.json": live,
  "1H.json": history("1H"),
  "6H.json": history("6H"),
  "24H.json": history("24H"),
  "7D.json": history("7D"),
};

test("one complete live bundle can still be warming up with no accepted work", () => {
  const data = parseBundle(publication, reading.time);
  expect(data.snapshot).toEqual(live);
  expect([...data.histories.keys()]).toEqual(["1H", "6H", "24H", "7D"]);
});

test("a delayed publication preserves its original timestamp", () => {
  const data = parseBundle(publication, reading.time + 90_000);
  expect(data.generatedAt).toBe(reading.time);
});

test("an empty live publication cannot replace the visible reading", () => {
  const data = { ...publication, "ordinary.json": { ...live, samples: [] } };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

test("mainnet cannot enter a private regtest dashboard", () => {
  const data = { ...publication, "ordinary.json": { ...live, network: "mainnet" } };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

test("all histories are required even when the selected view is live", () => {
  const { "7D.json": missing, ...incomplete } = publication;
  expect(() => parseBundle(incomplete, reading.time)).toThrow();
});

test("the browser rejects an extra top-level projection", () => {
  const data = { ...publication, "private.json": {} };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

test("the browser rejects unrecognized per-point metadata", () => {
  const points = [{ ...reading, segment: 1000, worker: "example" }];
  const data = { ...publication, "24H.json": { ...history("24H"), points } };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

test("an older history window invalidates the whole publication", () => {
  const data = { ...publication, "6H.json": { ...history("6H"), generatedAt: reading.time + 1 } };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

test("a live range cannot hide a stale final sample behind a fresh generation time", () => {
  const points = [{ ...reading, time: reading.time - 1, segment: 1000 }];
  const data = { ...publication, "1H.json": { ...history("1H"), points } };
  expect(() => parseBundle(data, reading.time)).toThrow();
});

for (const key of ["rate", "trend", "shares"]) {
  test(`a conflicting ${key} in any historical tail invalidates the publication`, () => {
    // Arrange
    const points = [{ ...reading, [key]: 1, segment: 1000 }];
    const data = { ...publication, "7D.json": { ...history("7D"), points } };
    // Act
    const parse = () => parseBundle(data, reading.time);
    // Assert
    expect(parse).toThrow();
  });
}

const mainnet = Object.fromEntries(
  Object.entries(publication).map(([name, file]) => [name, { ...file, network: "mainnet" }]),
);

test("private mainnet accepts all five projections when explicitly selected", () => {
  const bundle = parseBundle(mainnet, reading.time, "mainnet");
  expect(bundle.snapshot.network).toBe("mainnet");
  expect(bundle.histories.size).toBe(4);
});

test("the default parser stays pinned to regtest even for a complete mainnet publication", () => {
  expect(() => parseBundle(mainnet, reading.time)).toThrow();
});

test("the private mainnet reader never accepts a complete regtest publication", () => {
  expect(() => parseBundle(publication, reading.time, "mainnet")).toThrow();
});

for (const [name, wrong] of Object.entries(publication)) {
  test(`a regtest ${name} invalidates the entire mainnet publication`, () => {
    // Arrange
    const mixed = { ...mainnet, [name]: wrong };
    // Act
    const parse = () => parseBundle(mixed, reading.time, "mainnet");
    // Assert
    expect(parse).toThrow();
  });
}

test("the private mainnet reader rejects data after the sixty second freshness boundary", () => {
  const parse = (age: number) => parseBundle(mainnet, reading.time + age, "mainnet");
  expect(parse(60_000).generatedAt).toBe(reading.time);
  expect(() => parse(60_001)).toThrow("Stale publication");
});

test("a labeled offline fixture can never be consumed as live mainnet statistics", () => {
  const envelope = { fixture: true, bundle: mainnet };
  expect(() => parseBundle(envelope, reading.time, "mainnet")).toThrow();
});
