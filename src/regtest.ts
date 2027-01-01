import {
  type Source,
  type OrdinarySnapshot,
  ordinaryDelayed,
  ordinaryEstimates,
  parseOrdinary,
} from "./ordinary";
import { createMemo, createSignal, onCleanup, onMount, type Accessor } from "solid-js";

import { parseBundle, privateBundle } from "./edge";
import type { Range } from "./feed";
import type { HistoryWindow } from "./history";

export type Sample = {
  time: number;
  started: number;
  accepted: number;
  difficulty: number;
  best: number;
  lastShare: number;
};

export type Snapshot = {
  version: 1;
  network: "regtest";
  mode: "strict";
  samples: Sample[];
};

const fields = ["time", "started", "accepted", "difficulty", "best", "lastShare"] as const;
const delayedAfter = 10_000;

function validSample(value: unknown, now: number): value is Sample {
  if (!value || typeof value !== "object") return false;
  return (
    fields.every((key) => {
      const n = Reflect.get(value, key);
      return Number.isSafeInteger(n) && n >= 0;
    }) && Reflect.get(value, "time") <= now + 1000
  );
}

/** Never merge history across downtime, a new pool process or a rolled-back counter. */
export function parseSnapshot(input: unknown, now: number): Snapshot {
  if (!input || typeof input !== "object") throw Error("Missing regtest data");
  const { network, version, mode, samples } = input as Partial<Snapshot>;
  if (network !== "regtest" || version !== 1 || mode !== "strict" || !Array.isArray(samples)) {
    throw Error("Unknown regtest source");
  }
  const segment: Sample[] = [];
  for (const s of samples) {
    if (!validSample(s, now) || s.started > s.time || s.lastShare > s.time + 1000)
      throw Error("Invalid regtest counters");
    const prev = segment.at(-1);
    if (prev) {
      if (s.time <= prev.time) throw Error("Unordered regtest history");
      if (
        s.started !== prev.started ||
        s.time - prev.time > delayedAfter ||
        s.accepted < prev.accepted ||
        s.difficulty < prev.difficulty
      )
        segment.length = 0;
    }
    segment.push(s);
  }
  return { version, network, mode, samples: segment };
}

const fiveMinutes = 300_000;

/** Rate since collection began while warming up, then the last five minutes. */
export function estimates(snapshot: Snapshot) {
  const points: { time: number; rate: number; shares: number; warming: boolean }[] = [];
  const { samples } = snapshot;
  let left = 0;
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    while (samples[left + 1].time <= s.time - fiveMinutes) left++;
    const start = samples[left];
    const elapsed = s.time - start.time;
    const warming = elapsed < fiveMinutes;
    const shares = s.accepted - start.accepted;
    if (warming && shares === 0) continue;
    const rate = ((s.difficulty - start.difficulty) * 2 ** 32) / (elapsed / 1000);
    points.push({ time: s.time, rate, shares, warming });
  }
  return points;
}

export function axisUnit(max: number) {
  if (max >= 1e12) return { unit: "TH/s", divisor: 1e12 };
  if (max >= 1e9) return { unit: "GH/s", divisor: 1e9 };
  if (max >= 1e6) return { unit: "MH/s", divisor: 1e6 };
  if (max >= 1e3) return { unit: "kH/s", divisor: 1e3 };
  return { unit: "H/s", divisor: 1 };
}

/** Read one build-selected private source. Both profiles preserve the last good snapshot on failure. */
export function createLocalFeed(now: Accessor<number>, paused: Accessor<boolean>, source: Source) {
  const ordinary = source.mode === "ordinary-solo";
  const network = source.network === "mainnet" ? "Mainnet" : "Regtest";
  const [maybeDelivery, save] = createSignal<{
    snapshot: Snapshot | OrdinarySnapshot;
    maybeHistories?: Map<Range, HistoryWindow>;
  }>();
  const maybeSnapshot = createMemo(() => maybeDelivery()?.snapshot);
  const maybeHistory = (range: Range) => maybeDelivery()?.maybeHistories?.get(range);
  const url = privateBundle
    ? "/stats/pool.json"
    : ordinary
      ? "/stats/ordinary.json"
      : "/stats/regtest.json";
  const [archive, setArchive] = createSignal(false);
  const [failed, fail] = createSignal(false);
  onMount(() => {
    let disposed = false;
    let timer = 0;
    const cancel = new AbortController();
    async function poll() {
      try {
        if (!paused()) {
          const response = await fetch(url, {
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(4000)]),
          });
          if (!response.ok) throw Error("Collector unavailable");
          const delivery = response.headers.get("X-Stats-Source");
          if (ordinary && delivery !== "live" && delivery !== "archive")
            throw Error("Unknown statistics source");
          if (privateBundle && delivery !== "live") throw Error("Expected live publication");
          const json = await response.json();
          if (disposed || paused()) return;
          if (privateBundle) {
            const { snapshot, histories, generatedAt } = parseBundle(json, Date.now(), source.network);
            if (generatedAt < (latest()?.time ?? 0)) throw Error("Regressed publication");
            save({ snapshot, maybeHistories: histories });
          } else {
            const snapshot = ordinary
              ? parseOrdinary(json, source.network, Date.now())
              : parseSnapshot(json, Date.now());
            setArchive(delivery === "archive");
            save({ snapshot });
          }
          fail(false);
        }
      } catch {
        if (!disposed) fail(true);
      } finally {
        if (!disposed && !archive()) timer = window.setTimeout(poll, ordinary ? 15_000 : 2000);
      }
    }
    void poll();
    onCleanup(() => {
      disposed = true;
      cancel.abort();
      window.clearTimeout(timer);
    });
  });
  const latest = createMemo(() => maybeSnapshot()?.samples.at(-1));
  const age = () => now() - (latest()?.time ?? 0);
  const stale = () =>
    !archive() && !!latest() && (ordinary ? ordinaryDelayed(age()) : age() > delayedAfter);
  const status = () => {
    if (ordinary) {
      const label = `Ordinary · ${network}`;
      if (archive()) return `Saved ordinary · ${network}`;
      const state = paused()
        ? "Paused"
        : stale()
          ? "Data delayed"
          : failed()
            ? "Unavailable"
            : !maybeSnapshot()
              ? "Connecting"
              : "";
      return state ? `${label} · ${state}` : label;
    }
    if (archive()) return "Saved regtest";
    const mode = maybeSnapshot()?.mode;
    const label = mode === "strict" ? "Strict" : "Connecting";
    const state = paused() ? "Paused" : stale() ? "Data delayed" : failed() ? "Unavailable" : label;
    return `Regtest · ${state}`;
  };
  const rates = createMemo(() => {
    const data = maybeSnapshot();
    if (!data) return [];
    return data.version === 3 ? ordinaryEstimates(data) : estimates(data);
  });
  const rateTH = () => (rates().at(-1)?.rate ?? 0) / 1e12;
  return {
    maybeSnapshot,
    maybeHistory,
    latest,
    age,
    stale,
    failed,
    status,
    rates,
    rateTH,
    archive,
    source,
    ordinary,
    network,
  };
}
export type LocalFeed = ReturnType<typeof createLocalFeed>;
