import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { serveLocal, startCollector, latestSnapshot, pool } from "./local-pool";

// Only the disposable P1 child can select the loopback metrics port.
const verify = process.argv.includes("--verify");

const binary = resolve(
  process.env.HYDRAPOOL_BINARY ??
    join(process.env.CARGO_TARGET_DIR ?? join(pool, "target"), "debug/hydrapool"),
);
if (!(await Bun.file(binary).exists())) throw Error("Build the P1 hydrapool binary first (see README)");
const server = serveLocal(5191);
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
  let maybeStop: (() => Promise<void>) | undefined = await startCollector(port);
  try {
    const baseline = (await latestSnapshot()).samples.at(-1);
    assert.ok(baseline && baseline.accepted === 0, "Expected fresh strict pool");
    console.log(`Local dashboard: ${url} — strict regtest, low share rejected, zero accepted.`);
    const maybeProof = verify ? await (await import("./local-proof")).openProof(url) : undefined;
    try {
      let height = 0;
      for (const expected of [1, 2]) {
        if (expected === 2 && maybeProof) {
          await maybeStop();
          maybeStop = undefined;
          await maybeProof.checkDelayed();
          console.log("Collector stopped. Mining continues on the same session.");
        }
        console.log(`Mining strict difficulty-one share ${expected}/2 using six local CPU threads.`);
        command("mine");
        const result = await receive("confirmed");
        assert.equal(result.accepted, expected);
        if (height) assert.equal(result.height, height + 1);
        height = result.height;
        if (!maybeStop) maybeStop = await startCollector(port);
        await sleep(3000, undefined, { signal: cancel.signal });
        const snapshot = await latestSnapshot();
        const current = snapshot.samples.at(-1);
        assert.equal(current?.started, baseline.started);
        assert.equal(current.accepted, expected);
        assert.equal(current.difficulty, expected);
        console.log(
          `Confirmed height ${height}. Accepted ${expected}, assigned difficulty sum ${current.difficulty}.`,
        );
        await maybeProof?.checkReading(expected, snapshot);
        if (expected === 1 && maybeProof) {
          // Keep observing until a full five-minute rate is available for a restart check.
          const end = Math.max(baseline.time + 325000, current.time + 22000);
          console.log("Recording the full five-minute window before collector shutdown.");
          await sleep(Math.max(0, end - Date.now()), undefined, { signal: cancel.signal });
          await maybeProof.checkHistory(false);
        }
      }
      if (!verify) {
        console.log("Mining finished. Observing for six minutes. Ctrl-C stops early.");
        await sleep(360000, undefined, { signal: cancel.signal });
      }
    } finally {
      await maybeProof?.close();
    }
  } finally {
    await maybeStop?.();
  }
  command("stop");
  harness.stdin.end();
  assert.equal(await harness.exited, 0, "Regtest stack cleanup failed");
}
try {
  await run();
} finally {
  server.stop(true);
  if (!cancel.signal.aborted) terminate();
  await harness.exited;
}
