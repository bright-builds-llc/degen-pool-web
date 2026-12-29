import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { preview } from "vite";

// Compare rendered pixels over several display frames, including the interval
// when the simulation and the OS motion preference each stop the animation.
async function waveMoves(page: Page) {
  return page.locator("main canvas.energy").evaluate(async (canvas: HTMLCanvasElement) => {
    const before = canvas.toDataURL();
    for (let frame = 0; frame < 12; frame++) {
      await new Promise(requestAnimationFrame);
    }
    return before !== canvas.toDataURL();
  });
}

const external = process.argv[2];
const maybePreview = external
  ? undefined
  : await preview({ preview: { host: "127.0.0.1", port: 4187, strictPort: true } });
const base = external ?? "http://127.0.0.1:4187/";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1440, 720, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const choose = async (name: string) => {
      if (width <= 680) await button("Navigation").click();
      await button(name).click();
    };
    const checkWidth = async () =>
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.goto(base);
    await page.getByRole("heading", { name: "Pool overview" }).waitFor();
    await page.getByText("Synthetic data", { exact: true }).waitFor();
    await page.getByRole("slider").waitFor();
    await checkWidth();
    if (width === 1440) {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.ok(await waveMoves(page), "Overview should flow");
      await button("Pause simulation").click();
      assert.equal(await waveMoves(page), false, "Pause should freeze the wave");
      await button("Resume simulation").click();
      assert.ok(await waveMoves(page), "Resume should restart the wave");
    }
    await button("7D").click();
    await choose("Ambient");
    await page.locator(".ambient .chart").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("view"), "ambient");
    assert.equal(await button("7D").getAttribute("aria-pressed"), "true");
    assert.equal(await page.getByRole("table").count(), 0);
    await checkWidth();
    if (width === 390) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      assert.equal(await waveMoves(page), false, "Reduced motion should stop Ambient");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.ok(await waveMoves(page), "Ambient should flow again");
    }
    await page.reload();
    await page.locator(".ambient .chart").waitFor();
    await choose("Overview");
    await page.getByRole("heading", { name: "Pool overview" }).waitFor();
    await button("View all").click();
    await page.getByRole("heading", { name: "Share activity" }).waitFor();
    await checkWidth();
    await page.goBack();
    await page.getByRole("heading", { name: "Pool overview" }).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Passed Overview, Ambient, reload and history at ${width}px`);
  }
} finally {
  await browser.close();
  await maybePreview?.close();
}
