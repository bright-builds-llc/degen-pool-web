import { noise } from "./feed";

// The synthetic five-minute estimate usually sits between 122 and 154 TH/s.
// Leave headroom for peaks and keep the art visible even when the pool is idle.
export function energyLevel(rateTH: number) {
  // Half brightness at 1 TH/s for ordinary mainnet and 10 MH/s for CPU regtest.
  if (import.meta.env?.MODE === "ordinary-mainnet") return rateTH / (rateTH + 1);
  if (import.meta.env?.MODE === "regtest" || import.meta.env?.MODE === "ordinary-regtest")
    return rateTH / (rateTH + 0.00001);
  return Math.max(0, Math.min(1, (rateTH - 115) / 45));
}

export function advanceEnergy(level: number, rateTH: number, seconds: number) {
  // Integrate speed instead of multiplying elapsed time by the new rate.
  // Otherwise a share arriving hours into Ambient mode would jump the wave.
  const dt = Math.min(seconds, 0.1);
  const next = level + (energyLevel(rateTH) - level) * -Math.expm1(-dt / 3);
  return { level: next, travel: (0.18 + 0.32 * next) * dt };
}

export function brightness(level: number) {
  return 0.68 + 0.56 * level;
}

const width = 960;
const height = 170;
const spacing = 6;
const hill = (t: number, center: number, spread: number) => Math.exp(-(((t - center) / spread) ** 2));

// Keep the ridges and particle seeds fixed so that only the ripples move.
const ribbons = Array.from({ length: 63 }, (_, j) => {
  const z = j / 62;
  const ridge = Float32Array.from({ length: width / spacing + 1 }, (_, column) => {
    const t = (column * spacing) / width;
    return (
      113 +
      z * 60 -
      (67 - 28 * z) * hill(t, 0.39 - 0.1 * z, 0.105) -
      (111 - 11 * z) * hill(t, 0.72 + 0.15 * z, 0.118) -
      37 * hill(t, 0.96 + 0.07 * z, 0.085) -
      12 * Math.sin(12 * t + z * 4) -
      2 * Math.cos(29 * t + z * 6)
    );
  });
  const sparks = Array.from({ length: 5 }, (_, i) => noise(5 * j + i));
  return { z, ridge, sparks, opacity: 0.13 + 0.28 * (1 - z) + 0.08 * Math.sin(j * 0.21) };
});

/** Paint the original two-layer orange mesh at the given continuous phase. */
export function energyPainter(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = "rgb(251,90,15)";
  const wave = new Float32Array(width / spacing + 1);
  const dust = document.createElement("canvas");
  dust.width = ctx.canvas.width;
  dust.height = ctx.canvas.height;
  const layer = dust.getContext("2d");
  if (layer) {
    layer.scale(2, 2);
    for (let i = 0; i < 640; i++) {
      layer.fillStyle = `rgba(255,116,26,${noise(i) * 0.75})`;
      const size = noise(i + 1) * 1.8;
      layer.fillRect(noise(i + 2) * width, noise(i + 4) * height, size, size);
    }
  }
  return (phase: number, level: number) => {
    const light = brightness(level);
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = light * 0.8;
    ctx.drawImage(dust, 0, 0, width, height);
    ctx.fillStyle = "rgb(255,128,40)";
    for (const { z, ridge, sparks, opacity } of ribbons) {
      ctx.beginPath();
      for (let i = 0; i < ridge.length; i++) {
        const x = i * spacing;
        const t = x / width;
        wave[i] =
          ridge[i] - 7 * Math.sin(12 * t + z * 4 - phase) - 3 * Math.cos(29 * t + z * 6 - 1.65 * phase);
        ctx.lineTo(x, wave[i]);
      }
      ctx.globalAlpha = opacity * light;
      ctx.stroke();
      ctx.globalAlpha = 0.68 * light;
      for (const seed of sparks) {
        const x = ((seed + phase * (0.035 + 0.022 * z)) % 1) * width;
        const column = Math.floor(x / spacing);
        const y = wave[column] + (wave[column + 1] - wave[column]) * (x / spacing - column);
        ctx.fillRect(x, y, 1.7, 1.6);
      }
    }
  };
}
