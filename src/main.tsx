import { render } from "solid-js/web";
import { createSignal, createMemo, onCleanup, Show } from "solid-js";
import { Pause, Play, Monitor, X, Bitcoin, FlaskConical, Menu, CircleHelp } from "lucide-solid";
import { Chart } from "./chart";
import { history, latestShares, type Range, step } from "./feed";
import { Brand, Energy, Story } from "./identity";
import { Activity, Metrics } from "./metrics";
import { privateBundle } from "./edge";
import { createLocalFeed } from "./regtest";
import { maybeSource } from "./ordinary";
import { RegtestPanels, RegtestHelp } from "./regtest-panels";
import "./base.css";
import "./chart.css";
import "./layouts.css";

const LocalPanels = maybeSource ? RegtestPanels : undefined;
const LocalHelp = maybeSource ? RegtestHelp : undefined;
const source = "https://github.com/bright-builds-llc/degen-pool-web";
declare const __PROVENANCE__: { version: string; commit: string; built: string; run: string };
const build = __PROVENANCE__;
const views = ["overview", "ambient", "activity"] as const;
type View = (typeof views)[number];
function currentView(): View {
  const mode = new URL(location.href).searchParams.get("view");
  return views.find((view) => view === mode) ?? "overview";
}

function Footer(props: { about: () => void }) {
  return (
    <footer class="wrap">
      <button type="button" onClick={props.about}>
        Degen Pool · Digital Energy Generator
      </button>
      <span>
        <a href={source} target="_blank" rel="noopener noreferrer">
          Source
        </a>{" "}
        · MIT
        <FlaskConical size={14} /> v{build.version} ·
        <Show when={build.commit} fallback="Unavailable">
          <a href={`${source}/commit/${build.commit}`} target="_blank" rel="noopener noreferrer">
            {build.commit.slice(0, 8)}
          </a>
        </Show>{" "}
        ·
        <Show when={build.run} fallback={build.built}>
          <a href={`${source}/actions/runs/${build.run}`} target="_blank" rel="noopener noreferrer">
            {build.built}
          </a>
        </Show>
      </span>
    </footer>
  );
}
function Definitions() {
  return (
    <>
      <h2>Reading the dashboard</h2>
      <p>
        All readings are simulated. A new sample arrives every 15 seconds. Pausing freezes the feed while
        the clock keeps running. The orange waves move faster and glow brighter as the five-minute
        estimate rises.
      </p>
      <dl>
        <dt>Pool hashrate</dt>
        <dd>
          Estimated trillions of hashes per second, based on the difficulty of accepted shares. The
          five-minute line reacts quickly to lucky streaks. The hour average smooths them out.
        </dd>
        <dt>Active workers</dt>
        <dd>
          Workers with an accepted share in the past five minutes. One miner can run multiple workers.
        </dd>
        <dt>Accepted shares</dt>
        <dd>Shares accepted over the past hour. Each represents a piece of valid work.</dd>
        <dt>Best difficulty</dt>
        <dd>The highest share difficulty since the simulated pool restarted. G means billion.</dd>
        <dt>Last share</dt>
        <dd>
          Time since the latest accepted share in the sample. With a delayed feed, more recent shares may
          be missing.
        </dd>
      </dl>
    </>
  );
}
function Dashboard() {
  const [view, setView] = createSignal<View>(currentView());
  const activity = () => view() === "activity";
  const ambient = () => view() === "ambient";
  const [menu, setMenu] = createSignal(false);
  const [range, setRange] = createSignal<Range>("24H");
  const [local, setLocal] = createSignal(false);
  const [paused, pause] = createSignal(false);
  const [story, setStory] = createSignal(false);
  const origin = Date.now();
  const [now, setNow] = createSignal(origin);
  const [tick, setTick] = createSignal(0);
  const update = () => {
    const time = Date.now();
    setNow(time);
    if (!paused()) setTick(Math.floor((time - origin) / step));
  };
  const timer = window.setInterval(update, 1000);
  onCleanup(() => clearInterval(timer));
  const maybeFeed = maybeSource ? createLocalFeed(now, paused, maybeSource) : undefined;
  const points = createMemo(() => (maybeFeed ? [] : history(origin, tick(), range())));
  const rateTH = createMemo(() => (maybeFeed ? maybeFeed.rateTH() : points()[points().length - 1].rate));
  const events = createMemo(() => (maybeFeed ? [] : latestShares(origin, tick())));
  const age = () =>
    Math.max(0, Math.floor((maybeFeed ? maybeFeed.age() : now() - origin - tick() * step) / 1000));
  const frozen = () =>
    paused() ||
    Boolean(
      maybeFeed &&
        (maybeFeed.archive() || !maybeFeed.rates().length || maybeFeed.stale() || maybeFeed.failed()),
    );
  const toggleLabel = () => `${paused() ? "Resume" : "Pause"} ${maybeFeed ? "updates" : "simulation"}`;
  let dialog!: HTMLDialogElement;
  const open = (isStory: boolean) => {
    setMenu(false);
    setStory(isStory);
    dialog.showModal();
  };
  function navigate(next: View) {
    setMenu(false);
    setView(next);
    window.scrollTo(0, 0);
  }
  function go(next: View) {
    if (next !== view() && location.protocol !== "file:") {
      const url = new URL(location.href);
      if (next === "overview") url.searchParams.delete("view");
      else url.searchParams.set("view", next);
      window.history.pushState(null, "", url);
    }
    navigate(next);
  }
  const restore = () => navigate(currentView());
  window.addEventListener("popstate", restore);
  onCleanup(() => window.removeEventListener("popstate", restore));
  const heading = () => (
    <div>
      <h1>{activity() ? "Pool activity" : "Pool overview"}</h1>
      <div class="subtitle">
        <Bitcoin size={16} />{" "}
        {privateBundle ? "Hosted Hydrapool" : maybeFeed ? "Local Hydrapool" : "Bitcoin solo mining"}{" "}
        <i />{" "}
        <Show when={!maybeFeed?.archive()} fallback="Saved observations">
          <Show when={!maybeFeed || maybeFeed.latest()} fallback="Waiting for samples">
            {!maybeFeed && age() >= 60 ? "Data delayed · " : ""}Updated{" "}
            {age() === 0 ? "just now" : `${age()}s ago`}
          </Show>
        </Show>
      </div>
    </div>
  );
  const chart = () => (
    <Chart
      paused={paused()}
      points={points().map((p) => ({ ...p, maybeTrend: p.trend }))}
      maybeRange={{ value: range(), change: setRange }}
      about={() => open(false)}
      local={local()}
      toggleZone={() => setLocal(!local())}
    />
  );
  const metrics = () => (
    <Metrics
      points={points()}
      age={Math.floor((now() - events()[0].time) / 1000)}
      about={() => open(false)}
    />
  );
  const table = () => (
    <Activity
      events={events()}
      local={local()}
      full={activity()}
      open={() => go("activity")}
      back={() => go("overview")}
    />
  );
  return (
    <div
      class="app"
      classList={{ ambient: ambient(), regtest: !!maybeFeed, ordinary: maybeFeed?.ordinary }}
    >
      <header>
        <div class="wrap top">
          <button type="button" aria-label="Degen Pool home" onClick={() => go("overview")}>
            <Brand />
          </button>
          <nav classList={{ opened: menu() }}>
            <button
              type="button"
              aria-current={view() === "overview" ? "page" : undefined}
              onClick={() => go("overview")}
            >
              Overview
            </button>
            <button
              type="button"
              aria-current={activity() ? "page" : undefined}
              onClick={() => go("activity")}
            >
              Activity
            </button>
            <button
              type="button"
              aria-current={ambient() ? "page" : undefined}
              onClick={() => go("ambient")}
            >
              <Monitor size={16} /> Ambient
            </button>
            <button type="button" onClick={() => open(true)}>
              About
            </button>
          </nav>
          <div class="live" classList={{ paused: frozen() }}>
            <span />
            <span data-testid="feed-status">
              {maybeFeed ? maybeFeed.status() : paused() ? "Demo paused" : "Synthetic data"}
            </span>
            <Show when={!maybeFeed?.archive()}>
              <button
                type="button"
                aria-label={toggleLabel()}
                title={toggleLabel()}
                onClick={() => {
                  pause(!paused());
                  update();
                }}
              >
                {paused() ? <Play size={14} /> : <Pause size={14} />}
              </button>
            </Show>
          </div>
          <button
            type="button"
            class="help"
            title="How to read these metrics"
            aria-label="Metric definitions"
            onClick={() => open(false)}
          >
            <CircleHelp size={20} />
          </button>
          <button
            type="button"
            class="mobileMenu"
            aria-label="Navigation"
            aria-expanded={menu()}
            onClick={() => setMenu(!menu())}
          >
            {menu() ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <main class="wrap">
        <div classList={{ horizon: ambient(), heading: !ambient() }}>
          <Energy rateTH={rateTH()} paused={frozen() || story()} />
          <Show when={!ambient()}>{heading()}</Show>
        </div>
        {LocalPanels && maybeFeed ? (
          <LocalPanels
            feed={maybeFeed}
            now={now()}
            paused={paused()}
            local={local()}
            toggleZone={() => setLocal(!local())}
            about={() => open(false)}
            open={() => go("activity")}
            ambient={ambient()}
            activity={activity()}
          />
        ) : (
          <>
            <Show when={!activity()}>
              {chart()}
              {metrics()}
            </Show>
            <Show when={!ambient()}>{table()}</Show>
          </>
        )}
      </main>
      <Footer about={() => open(true)} />
      <dialog
        ref={dialog}
        onClose={() => setStory(false)}
        aria-label={story() ? "About Degen Pool" : "Reading the dashboard"}
        onPointerDown={(e) => {
          if (e.target === dialog) dialog.close();
        }}
      >
        <div class="modal">
          <button type="button" class="square close" aria-label="Close" onClick={() => dialog.close()}>
            <X size={18} />
          </button>
          <Show when={story()} fallback={LocalHelp ? <LocalHelp /> : <Definitions />}>
            <Story rateTH={rateTH()} paused={frozen()} />
          </Show>
        </div>
      </dialog>
    </div>
  );
}
const root = document.getElementById("root");
if (!root) throw Error("Missing root");
render(() => <Dashboard />, root);
