// Imported only by the local runner. The raw loopback API also has administrative
// routes, payout addresses and worker labels. Never serve or log its response.
import { readdirSync } from "node:fs";
import type { Sample, Snapshot } from "./src/regtest";

const metrics = [
  "start_time_seconds",
  "shares_accepted_total",
  "accepted_difficulty_total",
  "best_share",
  "last_update_seconds",
  "shares_rejected_total",
] as const;

/** Extract only whole, unlabelled counters from this disposable difficulty-one pool. */
export function readCounters(text: string, time: number): Sample {
  const values = new Map<string, number>();
  for (const line of text.split("\n")) {
    const name = line.split(" ", 1)[0];
    if (!metrics.some((key) => key === name)) continue;
    const raw = line.slice(name.length + 1).trim();
    if (values.has(name) || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
      throw Error("Invalid aggregate counter");
    values.set(name, Number(raw));
  }
  const read = (name: (typeof metrics)[number]) => {
    const value = values.get(name);
    if (value === undefined) throw Error(`Missing ${name}`);
    return value;
  };
  const sample = {
    time,
    started: read("start_time_seconds") * 1000,
    accepted: read("shares_accepted_total"),
    difficulty: read("accepted_difficulty_total"),
    best: read("best_share"),
    lastShare: read("last_update_seconds") * 1000,
  };
  if (
    read("shares_rejected_total") !== 1 ||
    sample.accepted !== sample.difficulty ||
    sample.started <= 0 ||
    sample.started > time ||
    sample.lastShare > time ||
    (sample.accepted === 0
      ? sample.best !== 0 || sample.lastShare !== 0
      : sample.best === 0 || sample.lastShare < sample.started)
  ) {
    throw Error("Counters do not match the strict P1 control");
  }
  return sample;
}

/** Collect one snapshot from the API port of the child launched by the P1 harness. */
export async function scrape(port: number) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid local pool port");
  const response = await fetch(`http://127.0.0.1:${port}/metrics`, {
    redirect: "error",
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw Error(`Hydrapool metrics HTTP ${response.status}`);
  return readCounters(await response.text(), Date.now());
}

/** Only the dedicated regtest bundle and the aggregate snapshot are public to this loopback origin. */
export function serveLocal(snapshot: () => Snapshot, port: number) {
  const root = "output/regtest";
  const files = new Map([["/", Bun.file(`${root}/index.html`)]]);
  for (const name of readdirSync(`${root}/assets`)) {
    if (/^[\w-]+\.(js|css)$/.test(name))
      files.set(`/assets/${name}`, Bun.file(`${root}/assets/${name}`));
  }
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch(request, server) {
      if (request.headers.get("host") !== `127.0.0.1:${server.port}` || request.method !== "GET")
        return new Response(null, { status: 403 });
      const path = new URL(request.url).pathname;
      const headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      };
      if (path === "/stats/regtest.json") return Response.json(snapshot(), { headers });
      const file = files.get(path);
      return file ? new Response(file, { headers }) : new Response(null, { status: 404 });
    },
  });
}
