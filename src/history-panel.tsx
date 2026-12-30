import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { RefreshCw } from "lucide-solid";
import { count, type Range } from "./feed";
import {
  type HistoryWindow,
  historyX,
  nearestIndex,
  parseHistory,
  duration,
  maybeFitReadings,
  segments,
} from "./history";
import { privateBundle } from "./edge";
import type { Source } from "./ordinary";
import { axisUnit } from "./regtest";

type HistoryProps = {
  maybeBundledHistory?: HistoryWindow;
  source: Source;
  range: Range;
  local: boolean;
  toggleZone: () => void;
};
type PlotProps = { history: HistoryWindow; local: boolean; toggleZone: () => void };

function stamp(time: number, local: boolean) {
  const d = new Date(time);
  const day = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: local ? undefined : "UTC",
  });
  const hour = local ? d.toTimeString().slice(0, 8) : d.toISOString().slice(11, 19);
  return { day, hour, full: `${day} · ${hour} ${local ? "local" : "UTC"}` };
}

type Curve = {
  runs: ReturnType<typeof segments>;
  color: string;
  name: string;
};

function ArchiveSegments({ series, y }: { series: Curve[]; y: (value: number) => number }) {
  return (
    <>
      <svg class="trace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <For each={series}>
          {(curve) => (
            <For each={curve.runs}>
              {(run) => (
                <Show when={run.length > 1}>
                  <polyline
                    data-testid="history-segment"
                    data-series={curve.name}
                    points={run.map((v) => `${v.x.toFixed(5)},${y(v.value).toFixed(5)}`).join(" ")}
                    stroke={curve.color}
                    stroke-width={curve.name === "rate" ? 2.2 : 1.8}
                    stroke-dasharray={curve.name === "rate" ? "none" : "6 4"}
                    vector-effect="non-scaling-stroke"
                  />
                </Show>
              )}
            </For>
          )}
        </For>
      </svg>
      <For each={series}>
        {(curve) => (
          <For each={curve.runs}>
            {(run) => (
              <Show when={run.length === 1}>
                <i
                  data-testid="history-segment"
                  data-series={curve.name}
                  class="archive-point"
                  style={{
                    left: `${run[0].x}%`,
                    top: `${y(run[0].value)}%`,
                    background: curve.color,
                  }}
                />
              </Show>
            )}
          </For>
        )}
      </For>
    </>
  );
}

function HistoryPlot(p: PlotProps) {
  const history = p.history;
  const { points } = history;
  const [maybeIndex, select] = createSignal<number>();
  const rate = segments(history, "rate");
  const trend = segments(history, "trend");
  const peak = points.reduce((max, point) => Math.max(max, point.rate ?? 0, point.trend ?? 0), 0);
  const { unit, divisor } = axisUnit(peak);
  const interval = Math.max(0.01, Math.ceil((peak / divisor) * 30) / 100);
  const y = (value: number) => 100 - 25 * (value / divisor / interval);
  const x = (i: number) => historyX(history, points[i].time);
  const selected = () => points[maybeIndex() ?? points.length - 1];
  const format = (value: number | null) => {
    if (value === null) return "—";
    if (value > 0 && value / divisor < 0.01) return "<0.01";
    return (value / divisor).toFixed(2);
  };
  const tick = (percent: number) => {
    const time = history.generatedAt - (1 - percent / 100) * duration(history);
    const label = stamp(time, p.local);
    return duration(history) > 86400000
      ? label.day
      : label.hour.slice(0, duration(history) < 600000 ? 8 : 5);
  };
  function move(e: PointerEvent) {
    const bounds = (e.currentTarget as HTMLElement).getBoundingClientRect();
    select(nearestIndex(history, (e.clientX - bounds.left) / bounds.width));
  }
  function step(e: KeyboardEvent) {
    const end = points.length - 1;
    const index = maybeIndex() ?? end;
    const keys: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: end,
    };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    select(Math.min(end, Math.max(0, keys[e.key])));
  }
  const latest = points[points.length - 1];
  const measured = points.findLast((point) => point.rate !== null) ?? latest;
  const series = [
    { runs: rate, color: "var(--orange)", name: "rate" },
    { runs: trend, color: "var(--blue)", name: "trend" },
  ];
  return (
    <>
      <div class="chartHead">
        <div class="reading">
          <span class="metricLabel">
            Historical hashrate · {history.maybeSpan ? "Fitted" : history.range}
          </span>
          <div class="rate">
            <strong data-testid="history-rate">{format(measured.rate)}</strong>
            <span>{unit}</span>
          </div>
          <Show when={history.maybeSpan || measured.time !== latest.time}>
            <small class="archive-asof">
              Last complete estimate · {stamp(measured.time, p.local).full}
            </small>
          </Show>
        </div>
        <div class="archive-summary">
          <span>
            1h average <b>{latest.trend === null ? "—" : `${format(latest.trend)} ${unit}`}</b>
          </span>
          <span>
            Accepted · 1h <b>{latest.shares === null ? "—" : count(latest.shares)}</b>
          </span>
        </div>
      </div>
      <Show
        when={rate.length || trend.length}
        fallback={
          <p class="archive-empty">
            No complete five-minute estimate yet. A continuous five-minute window is required.
          </p>
        }
      >
        <div class="graph">
          <div
            class="plot"
            role="slider"
            tabindex={0}
            aria-label="Inspect historical hashrate"
            aria-valuemin={0}
            aria-valuemax={points.length - 1}
            aria-valuenow={maybeIndex() ?? points.length - 1}
            aria-valuetext={`${stamp(selected().time, p.local).full}, 5 minutes ${format(selected().rate)} ${unit}, 1 hour ${format(selected().trend)} ${unit}`}
            onPointerDown={move}
            onPointerMove={move}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") select(undefined);
            }}
            onKeyDown={step}
            onBlur={() => select(undefined)}
          >
            <For each={[0, 1, 2, 3, 4]}>
              {(i) => (
                <div class="gridline" style={{ top: `${i * 25}%` }}>
                  <span>{Number(((4 - i) * interval).toFixed(2))}</span>
                </div>
              )}
            </For>
            <ArchiveSegments series={series} y={y} />
            <For each={[0, 25, 50, 75, 100]}>
              {(percent) => (
                <span
                  class="tick"
                  classList={{ "archive-detail": percent % 50 !== 0 }}
                  style={{ left: `${percent}%` }}
                >
                  {tick(percent)}
                </span>
              )}
            </For>
            <Show when={maybeIndex() !== undefined}>
              <div class="cursor" style={{ left: `${x(maybeIndex() ?? 0)}%` }}>
                <Show when={selected().rate !== null}>
                  <div class="mark" style={{ top: `${y(selected().rate ?? 0)}%` }} />
                </Show>
              </div>
              <div
                class="tooltip archive-tooltip"
                classList={{ "archive-left": x(maybeIndex() ?? 0) > 50 }}
              >
                <strong>{stamp(selected().time, p.local).full}</strong>
                <span>
                  5 min{" "}
                  <b>
                    {format(selected().rate)} {unit}
                  </b>
                </span>
                <span>
                  1 hour{" "}
                  <b>
                    {format(selected().trend)} {unit}
                  </b>
                </span>
                <span>
                  Shares · 1h <b>{selected().shares ?? "—"}</b>
                </span>
              </div>
            </Show>
          </div>
        </div>
        <div class="legend">
          <span>
            <i />
            5m estimate
          </span>
          <span>
            <i class="trend-key" />
            1h average
          </span>
          <button type="button" class="zone" onClick={p.toggleZone}>
            {p.local ? "Local time" : "UTC"}
          </button>
        </div>
      </Show>
    </>
  );
}

/** The authenticated build receives all ranges with the live feed. Local files load on demand. */
export function HistoryPanel(p: HistoryProps) {
  const [maybeLocalHistory, setHistory] = createSignal<HistoryWindow>();
  const maybeHistory = () => (privateBundle ? p.maybeBundledHistory : maybeLocalHistory());
  const [fitted, setFitted] = createSignal(false);
  const maybeFit = createMemo(() => {
    const data = maybeHistory();
    return data ? maybeFitReadings(data) : undefined;
  });
  const [pending, setPending] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const cancel = new AbortController();
  async function refresh() {
    if (pending()) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/stats/history/${p.range}.json`, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(6000)]),
      });
      if (!response.ok) throw Error("History unavailable");
      const next = parseHistory(await response.json(), p.range, p.source);
      if (!cancel.signal.aborted) setHistory(next);
    } catch {
      if (!cancel.signal.aborted) setFailed(true);
    } finally {
      if (!cancel.signal.aborted) setPending(false);
    }
  }
  if (!privateBundle) onMount(() => void refresh());
  onCleanup(() => cancel.abort());
  const status = createMemo(() => {
    const latest = maybeHistory()?.points.at(-1);
    if (pending()) return "Loading history…";
    if (privateBundle && !maybeHistory()) return "Waiting for history…";
    const n = maybeHistory()?.points.length ?? 0;
    const label = latest
      ? `Last sample ${stamp(latest.time, p.local).full} · ${n} ${n === 1 ? "sample" : "samples"}`
      : "";
    if (failed()) return label ? `Refresh failed · ${label}` : "History unavailable";
    return label || `No samples in the last ${p.range.toLowerCase()}`;
  });
  return (
    <section
      class="panel chart archive"
      data-testid="history-panel"
      aria-label="Historical pool statistics"
    >
      <div class="archive-header">
        <span role="status" data-testid="history-status">
          {status()}
        </span>
        <Show when={maybeFit()}>
          <button class="fit" type="button" aria-pressed={fitted()} onClick={() => setFitted(!fitted())}>
            {fitted() ? "Full range" : "Fit readings"}
          </button>
        </Show>
        <Show when={!privateBundle}>
          <button
            type="button"
            aria-label="Refresh history"
            title="Refresh history"
            class="square"
            disabled={pending()}
            onClick={refresh}
          >
            <RefreshCw size={16} />
          </button>
        </Show>
      </div>
      <Show when={(fitted() && maybeFit()) || maybeHistory()} keyed>
        {(data) => (
          <Show when={data.points.length}>
            <HistoryPlot history={data} local={p.local} toggleZone={p.toggleZone} />
          </Show>
        )}
      </Show>
    </section>
  );
}
