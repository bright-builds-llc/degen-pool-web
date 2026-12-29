import { For, createSignal, Show } from "solid-js";
import { Users, ShieldCheck, Trophy, Timer, ArrowRight, ArrowLeft, Check, Download } from "lucide-solid";
import { best, count, formatDifficulty, type Point, type latestShares } from "./feed";
type Events = ReturnType<typeof latestShares>;

function Spark(props: { data: number[] }) {
  const path = () => {
    const min = Math.min(...props.data),
      span = Math.max(...props.data) - min || 1;
    return props.data
      .map((v, i) => `${(i * 100) / (props.data.length - 1)},${30 - (27 * (v - min)) / span}`)
      .join(" ");
  };
  return (
    <svg class="spark" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={path()}
        stroke="currentColor"
        stroke-width="1.7"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  );
}
export function Metrics(props: { points: Point[]; age: number; about: () => void }) {
  const recent = () => props.points.slice(-42);
  const latest = () => props.points[props.points.length - 1];
  return (
    <div class="metrics">
      <button type="button" class="panel stat violet" onClick={props.about}>
        <span>
          <Users />
          Active workers
        </span>
        <strong>{latest().workers}</strong>
        <Spark data={recent().map((p) => p.workers)} />
        <small>Last 5 minutes</small>
      </button>
      <button type="button" class="panel stat mint" onClick={props.about}>
        <span>
          <ShieldCheck />
          Accepted shares
        </span>
        <strong>{count(latest().shares)}</strong>
        <Spark data={recent().map((p) => p.shares)} />
        <small>Last hour</small>
      </button>
      <button type="button" class="panel stat gold" onClick={props.about}>
        <span>
          <Trophy />
          Best difficulty
        </span>
        <strong>
          {best} <em>G</em>
        </strong>
        <div class="rank" aria-hidden="true">
          {Array.from({ length: 23 }, (_, i) => (
            <i style={{ height: `${6 + (i % 4) * 2 + i * (i > 16 ? 1 : 0.46)}px` }} />
          ))}
        </div>
        <small>Since restart</small>
      </button>
      <button type="button" class="panel stat blue" onClick={props.about}>
        <span>
          <Timer />
          Last share
        </span>
        <strong>
          {props.age}
          <em>s ago</em>
        </strong>
        <svg class="spark" viewBox="0 0 100 34" aria-hidden="true">
          <path
            d="M0 20h16l5-6 6 11 6-7h14l7-15 8 28 7-13h7l6-7 5 9h13"
            stroke="currentColor"
            stroke-width="1.6"
            fill="none"
          />
        </svg>
        <small>Last accepted share</small>
      </button>
    </div>
  );
}
export function Activity(props: {
  events: Events;
  local: boolean;
  full: boolean;
  open: () => void;
  back: () => void;
}) {
  const [high, filter] = createSignal(false);
  const list = () => props.events.filter((e) => !high() || e.diff >= 1e6).slice(0, props.full ? 36 : 5);
  const csv = () =>
    [
      "UTC,Share,Difficulty,Status",
      ...list().map((e) =>
        [new Date(e.time).toISOString(), e.id, Math.round(e.diff), "Accepted"].join(","),
      ),
    ].join("\n");
  return (
    <section class="panel activity">
      <div class="tableHead">
        <h2>{props.full ? "Share activity" : "Recent shares"}</h2>
        <Show
          when={props.full}
          fallback={
            <button type="button" onClick={props.open}>
              View all <ArrowRight size={15} />
            </button>
          }
        >
          <div class="activityTools">
            <select
              aria-label="Share difficulty"
              onChange={(e) => filter(e.currentTarget.value === "high")}
            >
              <option value="all">All difficulties</option>
              <option value="high">≥ 1 M</option>
            </select>
            <a
              download="degen-synthetic-shares.csv"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv())}`}
              aria-label="Download synthetic shares CSV"
              title="Download CSV"
            >
              <Download size={16} />
            </a>
          </div>
        </Show>
      </div>
      <table>
        <thead>
          <tr>
            <th>Time ({props.local ? "local" : "UTC"})</th>
            <th>Share ID</th>
            <th>Difficulty</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <For
            each={list()}
            fallback={
              <tr>
                <td colspan={4}>No recent shares in this range.</td>
              </tr>
            }
          >
            {(e) => (
              <tr>
                <td>
                  {props.local
                    ? new Date(e.time).toTimeString().slice(0, 8)
                    : new Date(e.time).toISOString().slice(11, 19)}
                </td>
                <td>#{e.id}</td>
                <td>{formatDifficulty(e.diff)}</td>
                <td>
                  <span>
                    <Check size={14} /> Accepted
                  </span>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.full}>
        <button type="button" class="return" onClick={props.back}>
          <ArrowLeft size={15} /> Back to dashboard
        </button>
      </Show>
    </section>
  );
}
