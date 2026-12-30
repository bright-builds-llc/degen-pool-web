import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import type { Snapshot } from "./src/regtest";

export const pool = resolve("../hydrapool-p1-port");
const collector = join(pool, "scripts/stats/collect.mjs");
const directory = resolve("output/hydrapool-stats");
const snapshots = join(directory, "snapshots");
const routes = new Map([["/stats/regtest.json", "regtest.json"]]);
for (const range of ["1H", "6H", "24H", "7D"])
  routes.set(`/stats/history/${range}.json`, `${range}.json`);

/** Read the most recent complete publication from the local collector. */
export async function latestSnapshot(): Promise<Snapshot> {
  return JSON.parse(await readFile(join(snapshots, "regtest.json"), "utf8"));
}

/** Launch a fresh process for this pool, reusing the local aggregate database. */
export async function startCollector(port: number) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid local pool port");
  const child = Bun.spawn(["node", collector, directory, String(port)], {
    env: { PATH: process.env.PATH },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const stop = async () => {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
    const code = await child.exited;
    if (code !== 0) throw Error("Collector exited unexpectedly");
  };
  const reader = child.stdout.getReader();
  try {
    const ready = await reader.read();
    if (ready.done || new TextDecoder().decode(ready.value).trim() !== "ready")
      throw Error("No valid P1 source");
    return stop;
  } catch (error) {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
    await child.exited;
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Rebuild the static exports without a running pool or any CPU mining. */
export async function restoreHistory() {
  const child = Bun.spawn(["node", collector, directory, "--restore"], {
    env: { PATH: process.env.PATH },
    stderr: "inherit",
  });
  if ((await child.exited) !== 0) throw Error("Could not restore local statistics");
}

/** Only the local build and five allowlisted aggregate files are addressable. */
export function serveLocal(port: number, source: "live" | "archive" = "live") {
  const root = source === "archive" ? "output/regtest-archive" : "output/regtest";
  const folder = source === "archive" ? join(directory, "archive") : snapshots;
  return serveDashboard(port, source, root, async (path) => {
    const name = routes.get(path);
    return name ? readFile(join(folder, name), "utf8") : undefined;
  });
}

/** Bind a local dashboard build and a fixed set of same-origin aggregate reads. */
export function serveDashboard(
  port: number,
  source: "live" | "archive",
  root: string,
  read: (path: string) => Promise<string | undefined>,
) {
  const files = new Map([["/", Bun.file(`${root}/index.html`)]]);
  for (const name of readdirSync(`${root}/assets`)) {
    if (/^[\w-]+\.(js|css)$/.test(name))
      files.set(`/assets/${name}`, Bun.file(`${root}/assets/${name}`));
  }
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request, server) {
      if (request.headers.get("host") !== `127.0.0.1:${server.port}` || request.method !== "GET")
        return new Response(null, { status: 403 });
      const path = new URL(request.url).pathname;
      const headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      };
      if (path.startsWith("/stats/")) {
        try {
          const data = await read(path);
          if (data)
            return new Response(data, {
              headers: { ...headers, "Content-Type": "application/json", "X-Stats-Source": source },
            });
        } catch {
          return new Response("Statistics unavailable", { status: 503, headers });
        }
      }
      const file = files.get(path);
      return file ? new Response(file, { headers }) : new Response(null, { status: 404 });
    },
  });
}
