import { createMemo, createSignal, For } from "solid-js";
import { ordinaryIntervals, type OrdinarySnapshot } from "./ordinary";

type ActivityProps = {
  snapshot: OrdinarySnapshot;
  local: boolean;
  toggleZone: () => void;
};

/** Show the entire available segment, including the earliest recorded work interval. */
export function OrdinaryActivity(p: ActivityProps) {
  const [all, setAll] = createSignal(false);
  const rows = createMemo(() =>
    ordinaryIntervals(p.snapshot).filter((row) => all() || row.accepted !== "0"),
  );
  const stamp = (time: number) =>
    p.local ? new Date(time).toTimeString().slice(0, 8) : new Date(time).toISOString().slice(11, 19);
  return (
    <section class="panel activity">
      <div class="tableHead">
        <h2>Sample activity</h2>
        <button type="button" class="zone" onClick={p.toggleZone}>
          {p.local ? "Local time" : "UTC"}
        </button>
      </div>
      <div class="interval-options">
        <div>
          <b>Changes per interval</b>
          <p>Accepted shares and their combined assigned difficulty in the latest continuous segment.</p>
        </div>
        <fieldset class="segments" aria-label="Activity intervals">
          <button type="button" aria-pressed={!all()} onClick={() => setAll(false)}>
            Work only
          </button>
          <button type="button" aria-pressed={all()} onClick={() => setAll(true)}>
            All intervals
          </button>
        </fieldset>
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
