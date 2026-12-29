import { onMount } from "solid-js";
import { noise } from "./feed";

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

// Draw the layered energy field once, separately from the changing measurements.
export function Energy() {
  let canvas!: HTMLCanvasElement;
  onMount(() => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(2, 2);
    ctx.globalCompositeOperation = "lighter";
    const hill = (t: number, center: number, width: number) => Math.exp(-(((t - center) / width) ** 2));
    for (let j = 0; j < 63; j++) {
      const z = j / 62;
      ctx.beginPath();
      for (let i = 0; i <= 960; i += 2) {
        const t = i / 960;
        const y =
          113 +
          z * 60 -
          (67 - 28 * z) * hill(t, 0.39 - 0.1 * z, 0.105) -
          (111 - 11 * z) * hill(t, 0.72 + 0.15 * z, 0.118) -
          37 * hill(t, 0.96 + 0.07 * z, 0.085) -
          19 * Math.sin(12 * t + z * 4) -
          5 * Math.cos(29 * t + z * 6);
        ctx.lineTo(i, y);
        const r = noise(j * 1000 + i);
        if (r > 0.989) {
          ctx.fillStyle = "rgba(255,128,40,.68)";
          ctx.fillRect(i, y, 1.7, 1.6);
        }
      }
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = `rgba(251,90,15,${0.13 + 0.28 * (1 - z) + 0.08 * Math.sin(j * 0.21)})`;
      ctx.stroke();
    }
    for (let i = 0; i < 640; i++) {
      ctx.fillStyle = `rgba(255,116,26,${noise(i) * 0.75})`;
      const s = noise(i + 1) * 1.8;
      ctx.fillRect(noise(i + 2) * 960, noise(i + 4) * 170, s, s);
    }
  });
  return <canvas class="energy" ref={canvas} width="1920" height="340" />;
}
export function Story() {
  return (
    <>
      <div class="illustration">
        <Energy />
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
        Degen Pool is an independent Bitcoin solo mining pool project. This preview uses synthetic data.
        Mining hasn't opened yet.
      </p>
    </>
  );
}
