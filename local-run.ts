import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { serveLocal, scrape } from "./local-pool";
import type { Snapshot } from "./src/regtest";

// Only the disposable P1 child can select the loopback metrics port.
const verify = process.argv.includes("--verify");
const pool = resolve("../hydrapool-p1-port");
const binary = resolve(
  process.env.HYDRAPOOL_BINARY ??
    join(process.env.CARGO_TARGET_DIR ?? join(pool, "target"), "debug/hydrapool"),
);
if (!(await Bun.file(binary).exists())) throw Error("Build the P1 hydrapool binary first (see README)");
const snapshot: Snapshot = { version: 1, network: "regtest", mode: "strict", samples: [] };
const server = serveLocal(() => snapshot, verify ? 0 : 5191);
const url = server.url.href;
const harness = Bun.spawn(["bash", "scripts/p1/regtest.sh", "dashboard"], {
  cwd: pool,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmpdir(), HYDRAPOOL_BINARY: binary },
  stdin: "pipe",
  stdout: "pipe",
  stderr: "inherit",
  detached: true,
});
const cancel = new AbortController();
const stop = () => cancel.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
const terminate = () => {
  if (harness.exitCode === null && !harness.signalCode) process.kill(-harness.pid, "SIGTERM");
};
cancel.signal.addEventListener("abort", terminate, { once: true });

async function* messages(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const bytes of stream) {
    pending += decoder.decode(bytes, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) yield JSON.parse(line);
  }
}
const events = messages(harness.stdout);
async function receive(name: string) {
  const { value, done } = await events.next();
  if (done || value?.event !== name) throw Error(`P1 stopped before ${name}`);
  return value;
}
function command(action: "mine" | "stop") {
  harness.stdin.write(`${action}\n`);
  harness.stdin.flush();
}
async function run() {
  const { port } = await receive("ready");
  const baseline = await scrape(port);
  assert.equal(baseline.accepted, 0);
  snapshot.samples.push(baseline);
  console.log(`Local dashboard: ${url} — strict regtest, low share rejected, zero accepted.`);
  const collect = async () => {
    const sample = await scrape(port);
    assert.equal(sample.started, baseline.started, "Unexpected pool restart");
    snapshot.samples.push(sample);
    if (snapshot.samples.length > 1800) snapshot.samples.shift();
  };
  let publishing = true;
  let finished = false;
  const collector = async () => {
    while (!finished) {
      await sleep(2000, undefined, { signal: cancel.signal });
      if (!finished && publishing) await collect();
    }
  };
  const maybeProof = verify ? await (await import("./local-proof")).openProof(url) : undefined;
  const mine = async () => {
    let height = 0;
    for (const expected of [1, 2]) {
      if (expected === 2 && maybeProof) {
        publishing = false;
        await maybeProof.checkDelayed();
        console.log("Publication paused. Checking mining continuity on the same session.");
      }
      console.log(`Mining strict difficulty-one share ${expected}/2 using six local CPU threads.`);
      command("mine");
      const result = await receive("confirmed");
      assert.equal(result.accepted, expected);
      if (height) assert.equal(result.height, height + 1);
      height = result.height;
      publishing = true;
      await sleep(3000, undefined, { signal: cancel.signal });
      const current = snapshot.samples.at(-1);
      assert.equal(current?.accepted, expected);
      assert.equal(current.difficulty, expected);
      console.log(
        `Core confirmed regtest block ${height}. Accepted: ${expected}. Assigned difficulty sum: ${current.difficulty}.`,
      );
      await maybeProof?.checkReading(expected, snapshot);
    }
    if (!verify) {
      console.log(
        "Mining finished. Observing the five-minute window for another six minutes. Ctrl-C stops early.",
      );
      await sleep(360000, undefined, { signal: cancel.signal });
    }
    finished = true;
  };
  try {
    await Promise.all([collector(), mine()]);
    command("stop");
    harness.stdin.end();
    assert.equal(await harness.exited, 0, "Regtest stack cleanup failed");
  } finally {
    finished = true;
    await maybeProof?.close();
  }
}
try {
  await run();
} finally {
  server.stop(true);
  if (!cancel.signal.aborted) terminate();
  await harness.exited;
}
