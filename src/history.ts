import { strictSource, type Source } from "./ordinary";
import { ranges, type Range } from "./feed";

export type HistoryPoint = {
  time: number;
  rate: number | null;
  trend: number | null;
  shares: number | null;
  segment: number;
};

export type HistoryWindow = {
  range: Range;
  generatedAt: number;
  maybeSpan?: number;
  points: HistoryPoint[];
};

const validValue = (n: unknown) => n === null || (typeof n === "number" && Number.isFinite(n) && n >= 0);
const validInteger = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Optional local deep link. Only explicit supported ranges can trigger a history fetch. */
export function maybeInitialRange(search: string) {
  const chosen = new URLSearchParams(search).get("range");
  return (Object.keys(ranges) as Range[]).find((range) => range === chosen);
}

export function rangeDuration(range: Range) {
  return ranges[range] * 60_000;
}

/** Accept only the bounded, ordered, private payload for the requested period. */
export function parseHistory(
  input: unknown,
  requested: Range,
  source: Source = strictSource,
): HistoryWindow {
  if (!input || typeof input !== "object") throw Error("Missing history");
  const { version, network, mode, range, generatedAt, points } = input as Record<string, unknown>;
  if (
    version !== 2 ||
    network !== source.network ||
    mode !== source.mode ||
    range !== requested ||
    typeof generatedAt !== "number" ||
    !validInteger(generatedAt) ||
    generatedAt > 8.64e15 ||
    !Array.isArray(points) ||
    points.length > 361
  )
    throw Error("Invalid history source");

  const earliest = generatedAt - rangeDuration(requested);
  let previous = -1;
  const parsed: HistoryPoint[] = [];
  for (const point of points) {
    if (!point || typeof point !== "object") throw Error("Missing observation");
    const { time, rate, trend, shares, segment } = point as HistoryPoint;
    if (
      !validInteger(time) ||
      time <= previous ||
      time < earliest ||
      time > generatedAt ||
      !validInteger(segment) ||
      !validValue(rate) ||
      !validValue(trend) ||
      (shares !== null && !validInteger(shares))
    )
      throw Error("Invalid observation");
    parsed.push({ time, rate, trend, shares, segment });
    previous = time;
  }
  return { range: requested, generatedAt, points: parsed };
}

/** Trim only unmeasured edges. Interior gaps retain their original duration. */
export function maybeFitReadings(history: HistoryWindow): HistoryWindow | undefined {
  const first = history.points.findIndex((p) => p.rate !== null);
  const last = history.points.findLastIndex((p) => p.rate !== null);
  if (first < 0 || first === last) return undefined;
  const end = history.points[last].time;
  const span = end - history.points[first].time;
  if (span >= rangeDuration(history.range) * 0.8) return undefined;
  return {
    ...history,
    points: history.points.slice(first, last + 1),
    generatedAt: end,
    maybeSpan: span,
  };
}

export function duration(history: HistoryWindow) {
  return history.maybeSpan ?? rangeDuration(history.range);
}

/** Anchor both curves to the requested interval, including any unobserved time. */
export function historyX(history: HistoryWindow, time: number) {
  return 100 * (1 - (history.generatedAt - time) / duration(history));
}

type Reading = { x: number; value: number };

/** Each curve has its own warm-up period. Never join across gaps or restarts. */
export function segments(history: HistoryWindow, key: "rate" | "trend") {
  const runs: Reading[][] = [];
  let current: Reading[] = [];
  let prior = -1;
  for (const point of history.points) {
    const value = point[key];
    if (value === null) {
      current = [];
      continue;
    }
    if (prior !== point.segment || current.length === 0) {
      current = [];
      runs.push(current);
    }
    current.push({ x: historyX(history, point.time), value });
    prior = point.segment;
  }
  return runs;
}

/** Snap the readout to a measured timestamp, never an interpolated value. */
export function nearestIndex(history: HistoryWindow, fraction: number) {
  const time = history.generatedAt - (1 - fraction) * duration(history);
  let closest = 0;
  for (let index = 1; index < history.points.length; index++) {
    if (Math.abs(history.points[index].time - time) < Math.abs(history.points[closest].time - time))
      closest = index;
  }
  return closest;
}
