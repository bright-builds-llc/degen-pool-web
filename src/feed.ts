// A deterministic fixture makes every design comparison reproducible.
export const ranges = { "1H": 60, "6H": 360, "24H": 1440, "7D": 10080 };
export type Range = keyof typeof ranges;
export type Point = { time: number; rate: number; trend: number; shares: number; workers: number };
export const step = 15_000;
export const difficulty = 131072;
export const best = 4.82;
export const count = new Intl.NumberFormat("en-US").format;
export function noise(seed: number) {
  const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return n - Math.floor(n);
}
const shape = [
  104, 108, 101, 114, 116, 113, 123, 118, 125, 115, 105, 107, 105, 113, 109, 114, 127, 123, 137, 136,
  128, 131, 123, 119, 120, 111, 117, 115, 126, 119, 129, 132, 127, 145, 142, 136, 147, 141, 152, 144,
  132, 135, 124, 129, 122, 131, 130, 140, 139,
];
function signal(tick: number) {
  const hour = tick / 240;
  const j = 2 * (24 + hour);
  const i = Math.floor(j);
  const base =
    i >= 0 && i < shape.length - 1
      ? shape[i] + (shape[i + 1] - shape[i]) * (j - i)
      : hour >= 0
        ? 139 + 5 * Math.sin(hour * 3)
        : 110 + hour * 0.13 + 9 * Math.sin(hour * 0.56) + 6 * Math.sin(hour * 2);
  return base + 2 * Math.sin(tick * 0.024) + 2.4 * Math.sin(tick * 0.104) + 1.6 * Math.sin(tick * 0.15);
}
// Each tick covers 15 seconds. Aggregating accepted shares keeps the activity
// log, short estimate and one-hour trend consistent at all resolutions.
function bucket(tick: number) {
  const expected = (signal(tick) * 1e12 * 15) / (difficulty * 2 ** 32);
  return Math.floor(expected + noise(tick) * 1.6 - 0.3);
}
export function estimate(shares: number, seconds: number) {
  return (shares * difficulty * 2 ** 32) / seconds / 1e12;
}
const start = -8 * 24 * 240;
const cumulative = [0];
function total(tick: number) {
  const end = tick - start + 1;
  while (cumulative.length <= end) {
    const next = cumulative.length;
    cumulative.push(cumulative[next - 1] + bucket(next + start - 1));
  }
  return cumulative[end];
}
export function sample(origin: number, tick: number): Point {
  const sum = total(tick);
  const shares = sum - total(tick - 240);
  return {
    time: origin + tick * step,
    rate: estimate(sum - total(tick - 20), 300),
    trend: estimate(shares, 3600),
    shares,
    workers: Math.min(sum - total(tick - 20), Math.round(19 + signal(tick) / 4 + noise(tick) * 4)),
  };
}
export function history(origin: number, tick: number, range: Range) {
  const size = ranges[range] * 4;
  const stride = Math.max(1, Math.ceil(size / 360));
  const result: Point[] = [];
  for (let t = Math.ceil((tick - size) / stride) * stride; t < tick; t += stride)
    result.push(sample(origin, t));
  result.push(sample(origin, tick));
  return result;
}
export function latestShares(origin: number, tick: number) {
  const events = [];
  for (let t = tick; events.length < 36; t--) {
    const amount = bucket(t);
    for (let i = 0; i < amount; i++) {
      const time = origin + t * step - Math.round(((i + 0.15 + 0.7 * noise(t + i)) * step) / amount);
      events.push({ time, diff: difficulty / (0.0008 + 0.9992 * noise(time)), id: total(t) - i });
    }
  }
  return events.slice(0, 36);
}
export function formatDifficulty(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  return `${(n / 1e3).toFixed(2)} K`;
}
