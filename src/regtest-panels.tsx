import { createMemo, createSignal, Show, For } from "solid-js";
import { ShieldCheck, Trophy, Timer, Activity, ArrowRight } from "lucide-solid";
import { axisUnit, type RegtestFeed } from "./regtest";
import { Chart } from "./chart";
import { maybeInitialRange } from "./history";
import { HistoryPanel } from "./history-panel";
import { ranges, type Range } from "./feed";
import "./regtest.css";

type Props = {
  feed: RegtestFeed;
  now: number;
  paused: boolean;
  local: boolean;
  toggleZone: () => void;
  about: () => void;
  open: () => void;
  ambient: boolean;
  activity: boolean;
};

export function RegtestPanels(p: Props) {
  const data = p.feed;
  const [maybeRange, setRange] = createSignal<Range | undefined>(maybeInitialRange(location.search));

  const scale = createMemo(() => axisUnit(data.rates().reduce((max, s) => Math.max(max, s.rate), 0)));
  const points = createMemo(() =>
    data.rates().map(({ rate, time, shares, warming }) => ({
      rate: rate / scale().divisor,
      time,
      shares,
      maybeWarming: warming,
    })),
  );
  const recent = createMemo(
    () =>
      data
        .maybeSnapshot()
        ?.samples.slice(p.activity ? -36 : -6)
        .reverse() ?? [],
  );
  const sampleTime = (time: number) =>
    p.local ? new Date(time).toTimeString().slice(0, 8) : new Date(time).toISOString().slice(11, 19);
  const updated = () =>
    `Last sample ${sampleTime(data.latest()?.time ?? 0)} ${p.local ? "local" : "UTC"}`;
  return (
    <>
      <Show when={data.stale() || data.failed()}>
        <p class="panel notice" role="status">
          {data.stale() ? "Data delayed" : "Collector unavailable"} ·{" "}
          {data.latest() ? updated() : "Waiting for Hydrapool"}
        </p>
      </Show>
      <Show when={!p.activity}>
        <div class="range-toolbar">
          <fieldset class="segments" aria-label="Chart range">
            <button type="button" aria-pressed={!maybeRange()} onClick={() => setRange(undefined)}>
              {data.archive() ? "Latest" : "Live"}
            </button>
            <For each={Object.keys(ranges) as Range[]}>
              {(r) => (
                <button type="button" aria-pressed={r === maybeRange()} onClick={() => setRange(r)}>
                  {r}
                </button>
              )}
            </For>
          </fieldset>
        </div>
        <Show
          when={maybeRange()}
          keyed
          fallback={
            <Show
              when={data.latest()}
              fallback={<section class="panel notice">Collecting data · Local Hydrapool</section>}
            >
              <Show
                when={points().length > 0}
                fallback={
                  <section class="panel notice">
                    {data.archive()
                      ? "The saved segment has no rate estimate."
                      : "Collecting data · Waiting for accepted work or a full five-minute window"}
                  </section>
                }
              >
                <Chart
                  paused={p.paused || data.archive() || data.stale() || data.failed()}
                  points={points()}
                  maybeRegtest={{ unit: scale().unit, status: data.status() }}
                  about={p.about}
                  local={p.local}
                  toggleZone={p.toggleZone}
                />
              </Show>
            </Show>
          }
        >
          {(range) => <HistoryPanel range={range} local={p.local} toggleZone={p.toggleZone} />}
        </Show>
        <Show when={maybeRange() && data.latest()}>
          <p class="live-label">
            {data.archive() ? "Saved counters" : "Current pool counters"} · {updated()}
          </p>
        </Show>
      </Show>
      <Show when={data.latest()}>
        {(s) => (
          <>
            <Show when={!p.activity}>
              <div class="metrics">
                <button type="button" class="panel stat mint" onClick={p.about}>
                  <span>
                    <ShieldCheck />
                    Accepted shares
                  </span>
                  <strong data-testid="accepted">{s().accepted}</strong>
                  <small>Pool counter</small>
                </button>

                <button type="button" class="panel stat violet" onClick={p.about}>
                  <span>
                    <Activity />
                    Assigned work
                  </span>
                  <strong data-testid="difficulty">{s().difficulty}</strong>
                  <small>Accepted difficulty total</small>
                </button>
                <button type="button" class="panel stat gold" onClick={p.about}>
                  <span>
                    <Trophy />
                    Best difficulty
                  </span>
                  <strong>{s().best || "—"}</strong>
                  <small>Since restart</small>
                </button>
                <button type="button" class="panel stat blue" onClick={p.about}>
                  <span>
                    <Timer />
                    Last share
                  </span>
                  <strong>
                    {s().lastShare
                      ? `${Math.max(0, Math.floor(((data.archive() ? s().time : p.now) - s().lastShare) / 1000))}s ago`
                      : "—"}
                  </strong>
                  <small>
                    {!s().lastShare
                      ? "No shares yet"
                      : data.archive()
                        ? "At last sample"
                        : "Last accepted share"}
                  </small>
                </button>
              </div>
            </Show>
            <Show when={!p.ambient}>
              <section class="panel activity">
                <div class="tableHead">
                  <h2>Sample activity</h2>
                  <Show
                    when={!p.activity}
                    fallback={
                      <button type="button" onClick={p.toggleZone}>
                        {p.local ? "Local time" : "UTC"}
                      </button>
                    }
                  >
                    <button type="button" onClick={p.open}>
                      View all <ArrowRight size={15} />
                    </button>
                  </Show>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>Time ({p.local ? "local" : "UTC"})</th>
                      <th>Accepted</th>
                      <th>Difficulty Σ</th>
                      <th>Last share</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={recent()}>
                      {(sample) => (
                        <tr>
                          <td>{sampleTime(sample.time)}</td>
                          <td>{sample.accepted}</td>
                          <td>{sample.difficulty}</td>
                          <td>{sample.lastShare ? sampleTime(sample.lastShare) : "—"}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </section>
            </Show>
          </>
        )}
      </Show>
    </>
  );
}

export function RegtestHelp() {
  return (
    <>
      <h2>Local Hydrapool</h2>
      <p>
        These Bitcoin regtest counters come from a local pool. No real bitcoin can be earned. The browser
        checks for new samples every two seconds.
      </p>
      <p>
        With strict difficulty checks, estimated hashrate uses the change in accepted difficulty over the
        last five minutes. During startup it uses the shorter observed period. Small samples can
        fluctuate sharply.
      </p>
      <p>
        Sample activity lists cumulative counters. The live estimate starts again after a restart, a
        counter reset or a gap longer than ten seconds. The last good reading stays visible during
        interruptions.
      </p>
      <p>
        Select a time range to load recorded samples. Refresh to fetch the latest history. A gap
        separates disconnected runs. Historical estimates require five continuous minutes of work
        observations. The trend and share count require a full hour.
      </p>
    </>
  );
}
