import { createMemo, createSignal, For, Show, onMount, onCleanup } from "solid-js";
import {
  ArrowUpRight,
  ArrowDownRight,
  ChartNoAxesColumn,
  ChartSpline,
  Maximize2,
  Minimize2,
  Info,
} from "lucide-solid";
import { count, ranges, type Range } from "./feed";

type ChartProps = {
  paused: boolean;
  points: {
    rate: number;
    time: number;
    shares: number | null;
    maybeWarming?: boolean;
    maybeTrend?: number;
  }[];
  maybeRegtest?: { unit: string; status: string; ordinary: boolean };
  maybeRange?: { value: Range; change: (r: Range) => void };
  about: () => void;
  local: boolean;
  toggleZone: () => void;
};
export function Chart(props: ChartProps) {
  const [bars, setBars] = createSignal(false);
  const [expanded, setExpanded] = createSignal(false);
  const [showTrend, setShowTrend] = createSignal(!props.maybeRegtest);
  const unit = () => props.maybeRegtest?.unit ?? "TH/s";
  const [maybeSelected, pick] = createSignal<number>();
  const [width, setWidth] = createSignal(1000);
  let plot!: HTMLDivElement;
  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(plot.clientWidth));
    observer.observe(plot);
    const exitChart = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        setExpanded(false);
        pick(undefined);
      }
    };
    window.addEventListener("keydown", exitChart);
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener("keydown", exitChart);
    });
  });
  const formatRate = (rate: number) =>
    props.maybeRegtest?.ordinary && rate > 0 && rate < 0.01 ? "<0.01" : rate.toFixed(2);
  const last = () => props.points[props.points.length - 1];
  const rateLabel = () => {
    if (last().maybeWarming) return "Estimate since sampling began";
    if (props.maybeRegtest?.ordinary && props.points[0]?.maybeWarming) return "Startup + 5m estimates";
    return "5m estimate";
  };
  const displayedShares = (value: number | null) => (value === null ? "—" : count(value));
  const delta = () => (last().rate / props.points[0].rate - 1) * 100;
  const scale = createMemo(() => {
    const rates = props.points.flatMap((p) => [p.rate, p.maybeTrend ?? p.rate]);
    if (props.maybeRegtest)
      return { interval: Math.max(0.01, Math.ceil(Math.max(...rates) * 30) / 100), low: 0 };
    const min = Math.min(...rates),
      max = Math.max(...rates);
    const interval = Math.ceil((max - min + 6) / 20) * 5;
    const low = Math.round(((min + max) / 2 - interval * 2) / 5) * 5;
    return { interval, low };
  });
  const x = (i: number) => (props.points.length === 1 ? 100 : (100 * i) / (props.points.length - 1));
  const y = (rate: number) => 100 - (25 * (rate - scale().low)) / scale().interval;
  const line = (key: "maybeTrend" | "rate") =>
    props.points.map((p, i) => `${x(i).toFixed(3)},${y(p[key] ?? p.rate).toFixed(3)}`).join(" ");
  const rateLine = createMemo(() => line("rate"));
  const ticks = () =>
    props.maybeRegtest
      ? Math.min(props.points.length - 1, width() < 550 ? 2 : 6)
      : width() < 550
        ? 4
        : props.maybeRange?.value === "7D"
          ? 7
          : 8;
  const axisTime = (time: number, detail = false) => {
    const d = new Date(time);
    const day = d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: props.local ? undefined : "UTC",
    });
    const length = props.maybeRegtest ? 8 : 5;
    const clock = props.local
      ? d.toTimeString().slice(0, length)
      : d.toISOString().slice(11, 11 + length);
    if (detail) return `${day} · ${clock}`;
    if (props.maybeRange?.value === "7D") return day;
    return clock;
  };
  const selected = () => props.points[maybeSelected() ?? -1];
  const move = (e: PointerEvent) => {
    const bounds = plot.getBoundingClientRect();
    pick(
      Math.round(
        Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width)) * (props.points.length - 1),
      ),
    );
  };
  const step = (e: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const end = props.points.length - 1;
    const next = (maybeSelected() ?? end) + (e.key === "ArrowLeft" ? -1 : 1);
    pick(e.key === "Home" ? 0 : e.key === "End" ? end : Math.min(end, Math.max(0, next)));
  };
  return (
    <section class="chart panel" classList={{ expanded: expanded() }} aria-label="Pool hashrate">
      <Show when={expanded()}>
        <div class="expandedStatus">
          Degen Pool · {props.maybeRegtest?.status ?? (props.paused ? "Demo paused" : "Synthetic data")}
        </div>
      </Show>
      <div class="chartHead">
        <div class="reading">
          <button type="button" class="metricLabel" onClick={props.about}>
            Pool hashrate <Info size={15} />
          </button>
          <div class="rate">
            <strong>{formatRate(last().rate)}</strong>
            <span>{unit()}</span>
            <Show when={!props.maybeRegtest}>
              <span class="delta" classList={{ down: delta() < 0 }}>
                {delta() >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
                {Math.abs(delta()).toFixed(2)}%
              </span>
              <small>vs {props.maybeRange?.value.toLowerCase()} ago</small>
            </Show>
          </div>
        </div>
        <div class="controls">
          <Show when={!props.maybeRegtest}>
            <fieldset class="segments" aria-label="Time range">
              <For each={Object.keys(ranges) as Range[]}>
                {(r) => (
                  <button
                    type="button"
                    aria-pressed={r === props.maybeRange?.value}
                    onClick={() => {
                      pick(undefined);
                      props.maybeRange?.change(r);
                    }}
                  >
                    {r}
                  </button>
                )}
              </For>
            </fieldset>
          </Show>
          <button
            type="button"
            class="square"
            title={bars() ? "Show line chart" : "Show bar chart"}
            aria-label={bars() ? "Show line chart" : "Show bar chart"}
            onClick={() => setBars(!bars())}
          >
            {bars() ? <ChartSpline size={18} /> : <ChartNoAxesColumn size={18} />}
          </button>
          <button
            type="button"
            class="square"
            title={expanded() ? "Collapse chart" : "Expand chart"}
            aria-label={expanded() ? "Collapse chart" : "Expand chart"}
            onClick={() => setExpanded(!expanded())}
          >
            {expanded() ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
      </div>
      <div class="graph">
        <div
          class="plot"
          ref={plot}
          role="slider"
          tabindex={0}
          aria-label="Inspect hashrate over time"
          aria-valuemin={0}
          aria-valuemax={props.points.length - 1}
          aria-valuenow={maybeSelected() ?? props.points.length - 1}
          aria-valuetext={`${axisTime((selected() ?? last()).time, true)}, ${formatRate((selected() ?? last()).rate)} ${unit()}`}
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") pick(undefined);
          }}
          onBlur={() => pick(undefined)}
          onKeyDown={step}
        >
          <For each={[0, 1, 2, 3, 4]}>
            {(i) => (
              <div class="gridline" style={{ top: `${i * 25}%` }}>
                <span>{Number((scale().low + (4 - i) * scale().interval).toFixed(2))}</span>
              </div>
            )}
          </For>
          <Show when={props.points.length > 1}>
            <svg class="trace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="heat" x1="0" x2="0" y1="0" y2="1">
                  <stop stop-color="var(--orange)" stop-opacity=".31" />
                  <stop offset="1" stop-color="var(--orange)" stop-opacity=".008" />
                </linearGradient>
              </defs>
              <Show
                when={!bars()}
                fallback={
                  <path
                    d={props.points.map((p, i) => `M${x(i)} 100V${y(p.rate)}`).join("")}
                    stroke="var(--orange)"
                    stroke-width={68 / props.points.length}
                    opacity=".82"
                  />
                }
              >
                <polygon points={`0,100 ${rateLine()} 100,100`} fill="url(#heat)" />
                <polyline
                  points={rateLine()}
                  stroke="var(--orange)"
                  stroke-width="2.2"
                  vector-effect="non-scaling-stroke"
                />
              </Show>
              <Show when={showTrend()}>
                <polyline
                  points={line("maybeTrend")}
                  stroke="var(--blue)"
                  stroke-width="1.8"
                  stroke-dasharray="6 4"
                  vector-effect="non-scaling-stroke"
                />
              </Show>
            </svg>
          </Show>
          <div class="end" style={{ top: `${y(last().rate)}%` }} />
          <For each={Array.from({ length: ticks() + 1 }, (_, i) => i)}>
            {(i) => (
              <span class="tick" style={{ left: `${ticks() ? (100 * i) / ticks() : 100}%` }}>
                {i === ticks() && !props.paused
                  ? "Now"
                  : axisTime(
                      props.points[Math.round((i * (props.points.length - 1)) / (ticks() || 1))].time,
                    )}
              </span>
            )}
          </For>
          <Show when={selected()}>
            {(point) => (
              <div class="cursor" style={{ left: `${x(maybeSelected() ?? 0)}%` }}>
                <div class="mark" style={{ top: `${y(point().rate)}%` }} />
                <div
                  class="tooltip"
                  classList={{ flip: x(maybeSelected() ?? 0) > 50 }}
                  style={
                    width() < 445
                      ? {
                          left: `${Math.min(width() - 184, Math.max(0, (width() * x(maybeSelected() ?? 0)) / 100 - 92)) - (width() * x(maybeSelected() ?? 0)) / 100}px`,
                          transform: "none",
                        }
                      : {}
                  }
                >
                  <strong>
                    {axisTime(point().time, true)} {props.local ? "local" : "UTC"}
                  </strong>
                  <span>
                    {point().maybeWarming ? "Startup" : "5 min"}{" "}
                    <b>
                      {formatRate(point().rate)} {unit()}
                    </b>
                  </span>
                  <Show when={showTrend()}>
                    <span>
                      1 hour <b>{point().maybeTrend?.toFixed(2)} TH/s</b>
                    </span>
                  </Show>
                  <span>
                    {props.maybeRegtest && !props.maybeRegtest.ordinary ? "Shares" : "Shares · 1h"}{" "}
                    <b>{displayedShares(point().shares)}</b>
                  </span>
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
      <div class="legend">
        <span>
          <i />
          {rateLabel()}
        </span>
        <Show when={!props.maybeRegtest}>
          <button type="button" aria-pressed={showTrend()} onClick={() => setShowTrend(!showTrend())}>
            <i />
            1h average
          </button>
        </Show>
        <button type="button" class="zone" title="Switch time zone" onClick={props.toggleZone}>
          {props.local ? "Local time" : "UTC"}
        </button>
      </div>
    </section>
  );
}
