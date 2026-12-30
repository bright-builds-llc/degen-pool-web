import { ordinaryIntervals, type OrdinarySnapshot, type Network } from "./ordinary";

type Interval = ReturnType<typeof ordinaryIntervals>[number];

/** Assign a complete observed delta to the minute ending at or after its last sample.
 * Preserve the actual endpoints, including jitter and partial first and last minutes.
 */
export function minuteIntervals(snapshot: OrdinarySnapshot): Interval[] {
  const groups: Interval[] = [];
  const minute = (time: number) => Math.ceil(time / 60_000);
  for (const row of ordinaryIntervals(snapshot)) {
    const maybeLast = groups.at(-1);
    if (!maybeLast || minute(maybeLast.to) !== minute(row.to)) {
      groups.push(row);
      continue;
    }
    maybeLast.to = row.to;
    maybeLast.accepted = (BigInt(maybeLast.accepted) + BigInt(row.accepted)).toString();
    maybeLast.work = (BigInt(maybeLast.work) + BigInt(row.work)).toString();
  }
  return groups;
}

/** Export only the displayed aggregate intervals. Work is credited at its assigned difficulty. */
export function activityCsv(network: Network, rows: readonly Interval[]) {
  return (
    [
      "network,from_utc,to_utc,accepted_shares,assigned_difficulty,expected_hashes",
      ...rows.map(({ from, to, accepted, work }) =>
        [
          network,
          new Date(from).toISOString(),
          new Date(to).toISOString(),
          accepted,
          work,
          (BigInt(work) * 2n ** 32n).toString(),
        ].join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
