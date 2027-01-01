import { ranges, type Range } from "./feed";
import { parseHistory, type HistoryWindow } from "./history";
import { ordinaryDelayed, parseOrdinary, type Network } from "./ordinary";

export const privateBundle =
  (import.meta.env?.MODE === "ordinary-regtest" && import.meta.env?.VITE_POOL_BUNDLE === "1") ||
  (import.meta.env?.MODE === "ordinary-mainnet" &&
    import.meta.env?.VITE_POOL_BUNDLE === "private-mainnet");

const periods = Object.keys(ranges) as Range[];

/** Only expose a complete publication whose live and historical tails agree. */
export function parseBundle(input: unknown, now: number, network: Network = "regtest") {
  const source = { mode: "ordinary-solo", network } as const;
  if (!input || typeof input !== "object" || Object.keys(input).length !== periods.length + 1)
    throw Error("Unexpected publication");
  const files = input as Record<string, unknown>;
  const snapshot = parseOrdinary(files["ordinary.json"], source.network, now);
  const end = snapshot.samples.at(-1);
  if (!end) throw Error("Missing latest sample");
  if (network === "mainnet" && ordinaryDelayed(now - end.time)) throw Error("Stale publication");
  const histories = new Map<Range, HistoryWindow>();
  for (const range of periods) {
    const raw = files[`${range}.json`];
    const history = parseHistory(raw, range, source);
    const last = history.points.at(-1);
    if (
      Object.keys(raw as object).length !== 6 ||
      (raw as HistoryWindow).points.some((row) => Object.keys(row).length !== 5) ||
      history.generatedAt !== end.time ||
      !last ||
      last.time !== end.time ||
      last.rate !== end.rate ||
      last.trend !== end.trend ||
      last.shares !== end.shares
    )
      throw Error("Inconsistent history publication");
    histories.set(range, history);
  }
  return { snapshot, histories, generatedAt: end.time };
}
