import { createMemo, createSignal, For, Show } from "solid-js";
import { Download } from "lucide-solid";
import { activityCsv, minuteIntervals } from "./ordinary-rows";
import { ordinaryIntervals, type OrdinarySnapshot } from "./ordinary";

type ActivityProps = {
  snapshot: OrdinarySnapshot;
  local: boolean;
  toggleZone: () => void;
};

/** Show the entire available segment, including the earliest recorded work interval. */
export function OrdinaryActivity(p: ActivityProps) {
  const [all, setAll] = createSignal(false);
  const [minutes, setMinutes] = createSignal(p.snapshot.network === "mainnet");
  const intervals = createMemo(() =>
    minutes() ? minuteIntervals(p.snapshot) : ordinaryIntervals(p.snapshot),
  );
  const rows = createMemo(() => intervals().filter((row) => all() || row.accepted !== "0"));
  const stamp = (time: number) =>
    p.local ? new Date(time).toTimeString().slice(0, 8) : new Date(time).toISOString().slice(11, 19);
  return (
    <section class="panel activity">
      <div class="tableHead">
        <h2>Sample activity</h2>
        <div class="activityTools">
          <button type="button" class="zone" onClick={p.toggleZone}>
            {p.local ? "Local time" : "UTC"}
          </button>
          <Show when={rows().length}>
            <a
              download={`degen-${p.snapshot.network}-${minutes() ? "minutes" : "samples"}.csv`}
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(activityCsv(p.snapshot.network, rows()))}`}
              aria-label="Download visible intervals as CSV"
              title="Download visible intervals as CSV (UTC)"
            >
              <Download size={16} /> CSV
            </a>
          </Show>
        </div>
      </div>
      <div class="interval-options">
        <div>
          <b>{minutes() ? "Work by minute" : "Work by sample"}</b>
          <p>
            {minutes()
              ? "Each change counts in the minute it was observed. Times show actual sample boundaries."
              : "Accepted shares and their combined assigned difficulty in the latest continuous segment."}
          </p>
        </div>
        <div class="interval-controls">
          <fieldset class="segments" aria-label="Group activity">
            <button type="button" aria-pressed={minutes()} onClick={() => setMinutes(true)}>
              1 min
            </button>
            <button type="button" aria-pressed={!minutes()} onClick={() => setMinutes(false)}>
              Samples
            </button>
          </fieldset>
          <fieldset class="segments" aria-label="Activity intervals">
            <button type="button" aria-pressed={!all()} onClick={() => setAll(false)}>
              Work only
            </button>
            <button type="button" aria-pressed={all()} onClick={() => setAll(true)}>
              All intervals
            </button>
          </fieldset>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>From</th>
            <th>To ({p.local ? "local" : "UTC"})</th>
            <th>Accepted Δ</th>
            <th>Work Δ</th>
          </tr>
        </thead>
        <tbody>
          <For
            each={rows()}
            fallback={
              <tr>
                <td colspan={4}>No {all() ? "complete" : "accepted work"} intervals recorded yet.</td>
              </tr>
            }
          >
            {(row) => (
              <tr data-testid={row.accepted === "0" ? "idle-interval" : "work-interval"}>
                <td>{stamp(row.from)}</td>
                <td>{stamp(row.to)}</td>
                <td data-testid="accepted-delta">{row.accepted}</td>
                <td data-testid="work-delta">{row.work}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </section>
  );
}
