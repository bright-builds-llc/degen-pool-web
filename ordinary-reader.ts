import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { parseOrdinary, type Network } from "./src/ordinary";
import { parseHistory } from "./src/history";
import { ranges, type Range } from "./src/feed";

/** Project only validated, local collector exports. Never serve the source file or SQLite database. */
export function ordinaryReader(root: string, network: Network) {
  const directory = join(root, `collector-${network}`, "snapshots");
  const periods = new Map(
    (Object.keys(ranges) as Range[]).map((range) => [`/stats/history/${range}.json`, range]),
  );
  return async (path: string) => {
    const range = periods.get(path);
    if (!range && path !== "/stats/ordinary.json") return undefined;
    for (const folder of [root, join(root, `collector-${network}`), directory]) {
      const stat = await lstat(folder);
      if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
        throw Error("Expected private statistics directory");
    }
    const name = range ? `${range}.json` : "ordinary.json";
    const file = await open(
      join(directory, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.uid !== process.getuid?.() ||
        stat.mode & 0o077 ||
        stat.size > 256 * 1024
      )
        throw Error("Invalid ordinary statistics file");
      const input = JSON.parse(await file.readFile("utf8"));
      const now = Date.now();
      if (!range) return JSON.stringify(parseOrdinary(input, network, now));
      const mode = "ordinary-solo";
      const history = parseHistory(input, range, { network, mode });
      if (history.generatedAt > now + 1000) throw Error("Invalid history timestamp");
      return JSON.stringify({ version: 2, network, mode, ...history });
    } finally {
      await file.close();
    }
  };
}

/** Freeze one complete export so later mining cannot change a saved browser session. */
export async function captureOrdinary(read: ReturnType<typeof ordinaryReader>) {
  const live = await read("/stats/ordinary.json");
  if (!live) throw Error("Missing ordinary pool export");
  const time = JSON.parse(live).samples.at(-1)?.time;
  if (!time) throw Error("No recorded ordinary samples");
  const files = new Map([["/stats/ordinary.json", live]]);
  for (const range of Object.keys(ranges)) {
    const path = `/stats/history/${range}.json`;
    const text = await read(path);
    if (!text || JSON.parse(text).generatedAt !== time)
      throw Error("Export changed during capture. Retry after publication completes.");
    files.set(path, text);
  }
  return async (path: string) => files.get(path);
}
