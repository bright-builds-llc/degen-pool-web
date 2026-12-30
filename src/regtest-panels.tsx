import { createMemo, createSignal, Show, For } from "solid-js";
import { ShieldCheck, Trophy, Timer, Activity, ArrowRight } from "lucide-solid";
import { maybeSource } from "./ordinary";
import { axisUnit, type LocalFeed } from "./regtest";
import { OrdinaryActivity } from "./ordinary-activity";
import { Chart } from "./chart";
import { maybeInitialRange } from "./history";
import { privateBundle } from "./edge";
import { HistoryPanel } from "./history-panel";
import { ranges, type Range } from "./feed";
import "./regtest.css";

type Props = {
  feed: LocalFeed;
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
  const maybeActivity = createMemo(() => {
    const snapshot = data.maybeSnapshot();
    return p.activity && snapshot?.version === 3 ? snapshot : undefined;
  });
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
              fallback={
                <section class="panel notice">
                  Collecting data · {privateBundle ? "Hosted Hydrapool" : "Local Hydrapool"}
                </section>
              }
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
                  maybeRegtest={{ unit: scale().unit, status: data.status(), ordinary: data.ordinary }}
                  about={p.about}
                  local={p.local}
                  toggleZone={p.toggleZone}
                />
              </Show>
            </Show>
          }
        >
          {(range) => (
            <HistoryPanel
              maybeBundledHistory={data.maybeHistory(range)}
              source={data.source}
              range={range}
              local={p.local}
              toggleZone={p.toggleZone}
            />
          )}
        </Show>
        <Show when={maybeRange() && data.latest()}>
          <p class="live-label">
            {data.archive() ? "Saved counters" : "Current pool counters"} · {updated()}
          </p>
        </Show>
      </Show>
      <Show when={!p.activity && !maybeRange() && data.ordinary}>
        <OrdinarySummary feed={data} />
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
                  <strong data-testid="best">{s().best || "—"}</strong>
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
            <Show when={maybeActivity()}>
              {(snapshot) => (
                <OrdinaryActivity snapshot={snapshot()} local={p.local} toggleZone={p.toggleZone} />
              )}
            </Show>
            <Show when={!p.ambient && !maybeActivity()}>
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

function OrdinarySummary({ feed }: { feed: LocalFeed }) {
  const latest = () => feed.latest();
  const values = createMemo(() => {
    const sample = latest();
    if (!sample || !("trend" in sample)) return;
    const trend = sample.trend;
    const { unit, divisor } = axisUnit(trend ?? 0);
    return {
      average: trend === null ? "—" : `${(trend / divisor).toFixed(2)} ${unit}`,
      shares: sample.shares ?? "—",
      time: new Date(sample.time).toISOString().slice(11, 19),
    };
  });
  return (
    <Show when={values()}>
      {(v) => (
        <div class="ordinary-summary">
          <span>
            1h average <b data-testid="ordinary-trend">{v().average}</b>
          </span>
          <span>
            Accepted · 1h <b data-testid="ordinary-shares">{v().shares}</b>
          </span>
          <span>
            Last sample <b>{v().time} UTC</b>
          </span>
        </div>
      )}
    </Show>
  );
}

export function RegtestHelp() {
  if (maybeSource?.mode === "ordinary-solo")
    return (
      <>
        <h2>Ordinary solo pool</h2>
        <p>
          This private dashboard reads aggregate Hydrapool statistics for Bitcoin {maybeSource.network}.
          Live observations arrive every 15 seconds. A saved archive stays fixed at its last sample.
        </p>
        <p>
          Accepted shares count submissions. Assigned work adds the difficulty credited to each accepted
          share. The counters can persist across pool restarts. Best difficulty is the highest actual
          share difficulty since restart.
        </p>
        <p>
          The five-minute estimate uses assigned work over elapsed time. During startup the orange curve
          uses only the shorter observed interval. A gap over 35 seconds starts a new window. A dash
          means the full measurement is unavailable.
        </p>
        <p>
          History shows complete five-minute and one-hour windows.{" "}
          {privateBundle
            ? "All four time ranges update with the live feed."
            : "Refresh it to fetch a new snapshot."}{" "}
          The alert appears after 60 seconds without fresh live data.
        </p>
      </>
    );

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
