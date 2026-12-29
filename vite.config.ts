import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import pkg from "./package.json" with { type: "json" };
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const commit =
  process.env.GITHUB_SHA ??
  spawnSync("git", ["rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" }).stdout?.trim() ??
  "";
const run = process.env.GITHUB_RUN_ID ?? "";
const notices = [
  "solid-js",
  "lucide-solid",
  "@fontsource-variable/inter",
  "@fontsource-variable/space-grotesk",
]
  .map((name) => `${name}\n${readFileSync(`node_modules/${name}/LICENSE`, "utf8")}`)
  .join("\n");

export default defineConfig({
  plugins: [
    solid(),
    {
      name: "bundled-notices",
      apply: "build",
      transformIndexHtml(html) {
        return `${html}\n<!-- Third-party notices\n${notices}\n-->\n`;
      },
    },
  ],
  define: {
    __PROVENANCE__: JSON.stringify({
      version: pkg.version,
      commit,
      run,
      built: `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
    }),
  },
  build: { assetsInlineLimit: 200000, modulePreload: false },
});
