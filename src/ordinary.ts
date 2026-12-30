export type Network = "regtest" | "mainnet";
export type Source =
  { mode: "strict"; network: "regtest" } | { mode: "ordinary-solo"; network: Network };

export const strictSource = { mode: "strict", network: "regtest" } as const;

// Only a build-time mode can select the reader and its expected network.
export const maybeSource: Source | undefined =
  import.meta.env?.MODE === "ordinary-regtest"
    ? { mode: "ordinary-solo", network: "regtest" }
    : import.meta.env?.MODE === "ordinary-mainnet"
      ? { mode: "ordinary-solo", network: "mainnet" }
      : import.meta.env?.MODE === "regtest"
        ? strictSource
        : undefined;

type OrdinarySample = {
  time: number;
  started: number;
  lastShare: number;
  accepted: string;
  difficulty: string;
  best: string;
  rate: number | null;
  trend: number | null;
  shares: number | null;
};
export type OrdinarySnapshot = {
  version: 3;
  mode: "ordinary-solo";
  network: Network;
  samples: OrdinarySample[];
};
const u64Maximum = 2n ** 64n - 1n;
const gap = 35_000;
const validClock = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validRate = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0);

function unsigned(value: string) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(value) || BigInt(value) > u64Maximum)
    throw Error("Invalid unsigned counter");
  return BigInt(value);
}

function readSample(raw: unknown, now: number): OrdinarySample {
  if (!raw || typeof raw !== "object" || Object.keys(raw).length !== 9)
    throw Error("Invalid ordinary observation");
  const { time, started, lastShare, accepted, difficulty, best, rate, trend, shares } =
    raw as OrdinarySample;
  if (
    !validClock(time) ||
    time > now + 1000 ||
    !validClock(started) ||
    started === 0 ||
    started > time ||
    !validClock(lastShare) ||
    (lastShare !== 0 && (lastShare < started || lastShare > time))
  )
    throw Error("Invalid ordinary clock");
  const count = unsigned(accepted),
    work = unsigned(difficulty),
    peak = unsigned(best);
  if (
    work < count ||
    (count === 0n && (work !== 0n || lastShare !== 0)) ||
    (peak === 0n) !== (lastShare === 0)
  )
    throw Error("Invalid ordinary counters");
  if (
    !validRate(rate) ||
    !validRate(trend) ||
    (shares !== null && !validClock(shares)) ||
    (shares === null) !== (trend === null)
  )
    throw Error("Invalid ordinary window");
  return { time, started, lastShare, accepted, difficulty, best, rate, trend, shares };
}

/** Only consume the latest continuous segment for the configured network. */
export function parseOrdinary(input: unknown, network: Network, now: number): OrdinarySnapshot {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 4)
    throw Error("Missing ordinary statistics");
  const data = input as OrdinarySnapshot;
  if (
    data.version !== 3 ||
    data.mode !== "ordinary-solo" ||
    data.network !== network ||
    !Array.isArray(data.samples) ||
    data.samples.length > 241
  )
    throw Error("Unknown ordinary source");
  const samples: OrdinarySample[] = [];
  for (const raw of data.samples) {
    const sample = readSample(raw, now);
    const previous = samples.at(-1);
    if (previous) {
      const elapsed = sample.time - previous.time;
      if (elapsed <= 0) throw Error("Unordered ordinary observations");
      if (sample.started !== previous.started || elapsed > gap) {
        samples.length = 0;
      } else {
        const count = BigInt(sample.accepted) - BigInt(previous.accepted);
        const work = BigInt(sample.difficulty) - BigInt(previous.difficulty);
        if (
          count < 0n ||
          work < count ||
          (count === 0n && work !== 0n) ||
          sample.lastShare < previous.lastShare ||
          BigInt(sample.best) < BigInt(previous.best)
        )
          throw Error("Inconsistent ordinary deltas");
      }
    }
    samples.push(sample);
  }
  return { version: 3, mode: "ordinary-solo", network, samples };
}

export function ordinaryDelayed(age: number) {
  return age > 60_000;
}

/** Keep full-window estimates from Hydrapool. Warm-up is an explicitly shorter estimate. */
export function ordinaryEstimates(snapshot: OrdinarySnapshot) {
  const result: { time: number; rate: number; shares: number | null; warming: boolean }[] = [];
  const start = snapshot.samples[0];
  for (const sample of snapshot.samples) {
    const { time, shares, rate } = sample;
    if (rate !== null) {
      result.push({ time, shares, rate, warming: false });
      continue;
    }
    const elapsed = time - start.time;
    const work = BigInt(sample.difficulty) - BigInt(start.difficulty);
    if (elapsed <= 0 || elapsed >= 300_000 || work <= 0n || work > BigInt(Number.MAX_SAFE_INTEGER)) {
      result.length = 0;
      continue;
    }
    result.push({ time, shares, rate: (Number(work) * 2 ** 32 * 1000) / elapsed, warming: true });
  }
  return result;
}

/** Deltas use integer arithmetic throughout, including for restored counters above 2^53. */
export function ordinaryIntervals(snapshot: OrdinarySnapshot) {
  return snapshot.samples.slice(1).map((current, index) => {
    const previous = snapshot.samples[index];
    return {
      from: previous.time,
      to: current.time,
      accepted: (BigInt(current.accepted) - BigInt(previous.accepted)).toString(),
      work: (BigInt(current.difficulty) - BigInt(previous.difficulty)).toString(),
    };
  });
}
