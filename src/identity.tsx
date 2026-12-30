import { createEffect, createSignal, onMount, onCleanup } from "solid-js";
import { maybeSource } from "./ordinary";
import { advanceEnergy, energyLevel, energyPainter } from "./energy";

export function Brand() {
  return (
    <span class="wordmark">
      <svg width="38" height="38" viewBox="0 0 44 44" aria-hidden="true">
        <path
          fill="currentColor"
          d="M8 4h22L13 23h8L1 41l8-15H2l3-11h7l4-4H6ZM33 5C49 12 42 40 21 40H9l8-7h5c10 0 17-13 10-18l-3 4h5L19 31l6-10h-7z"
        />
      </svg>
      Degen Pool
    </span>
  );
}

type EnergyProps = { rateTH: number; paused: boolean };

/** A decorative energy field synchronized with the dashboard's hashrate. */
export function Energy(props: EnergyProps) {
  let canvas!: HTMLCanvasElement;
  onMount(() => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const paint = energyPainter(ctx);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const [reduced, setReduced] = createSignal(motion.matches);
    const [visible, setVisible] = createSignal(false);
    const [hidden, setHidden] = createSignal(document.hidden);
    const visibility = () => setHidden(document.hidden);
    const preference = () => setReduced(motion.matches);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(canvas);
    motion.addEventListener("change", preference);
    document.addEventListener("visibilitychange", visibility);
    onCleanup(() => {
      observer.disconnect();
      motion.removeEventListener("change", preference);
      document.removeEventListener("visibilitychange", visibility);
    });

    let level = energyLevel(props.rateTH);
    let phase = 0;
    paint(phase, level);
    createEffect(() => {
      if (props.paused || !visible() || hidden()) return;
      if (reduced()) {
        level = energyLevel(props.rateTH);
        paint(phase, level);
        return;
      }
      // Cap the decorative layer at 30 fps, independent of display refresh.
      let last = performance.now();
      let frame = 0;
      function draw(time: number) {
        frame = requestAnimationFrame(draw);
        const elapsed = time - last;
        if (elapsed < 1000 / 30 - 1) return;
        last = time;
        const next = advanceEnergy(level, props.rateTH, elapsed / 1000);
        level = next.level;
        phase += next.travel;
        paint(phase, level);
      }
      frame = requestAnimationFrame(draw);
      onCleanup(() => cancelAnimationFrame(frame));
    });
  });
  return <canvas class="energy" ref={canvas} width="1920" height="340" />;
}
export function Story(props: EnergyProps) {
  return (
    <>
      <div class="illustration">
        <Energy {...props} />
        <Brand />
      </div>
      <h2>Digital Energy Generator</h2>
      <p>
        There's a second meaning in our name. Take the <b>D</b> in digital, the <b>E</b> in energy and
        the <b>Gen</b> in generator. Put them together and you get <b>DE Gen</b>.
      </p>
      <p>
        It's a nod to Michael Saylor’s analogy of Bitcoin as digital energy. The name is our own little
        bit of wordplay.
      </p>
      <p>
        Degen Pool is an independent Bitcoin solo mining pool project.{" "}
        {maybeSource
          ? maybeSource.mode === "strict"
            ? "This preview reads local regtest statistics."
            : `This private dashboard reads ordinary solo pool statistics on ${maybeSource.network}.`
          : "This preview uses synthetic data."}{" "}
        Mining hasn't opened yet.
      </p>
    </>
  );
}
