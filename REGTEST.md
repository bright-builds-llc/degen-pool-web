# Local Hydrapool dashboard

Run one disposable regtest pool on this machine and watch a CPU worker submit two strict shares. This is a **local test**. It never opens public mining, starts hardware, connects to AWS or pays real bitcoin.

## Start from the sibling checkouts

Use the Degen Pool web checkout alongside the Bright Builds `hydrapool-p1-port` and `bitaxe-turnstile-system` checkouts. The Hydrapool checkout must include both `scripts/p1/regtest.sh dashboard` and `scripts/stats/collect.mjs`. See its P1 README for Rust, Node, platform and tool requirements. The harness downloads the digest-pinned Bitcoin Core 31.1 archive on each run. Use Bun 1.4.2 and install Chrome for the automated check.

From the web repository, prepare the local binary once and rebuild it whenever the pool source changes.

```bash
bun install --frozen-lockfile
export CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0
(cd ../hydrapool-p1-port && cargo +1.91.1 build --locked --bin hydrapool)
bun run regtest
```

If the build is in a separate target directory, set `CARGO_TARGET_DIR` to its absolute path or set `HYDRAPOOL_BINARY` to the local executable. Only use a trusted local build of this fork.

Open [the local dashboard](http://127.0.0.1:5191/) after the terminal reports the strict control. The local build is in `output/regtest`. No query string, URL or cookie can enable the collector in the public build. `bun run dev` continues to show synthetic data.

## What to expect

- **Regtest · Strict** appears after a deliberate low share is rejected with zero accepted work. Difficulty scaling and the difficulty bypass are disabled. One Stratum connection mines two difficulty-one shares using six CPU threads. On regtest both also solve blocks. Each search can take minutes and varies with luck and hardware. The P1 verifier has a 30-minute deadline.
- The browser polls every two seconds. Before the first acceptance it shows a collecting state until a complete five-minute window is available. A plotted point uses the increase in accepted difficulty times 2³² divided by observed seconds. The startup estimate is noisy and is not a CPU benchmark. The animation's local response has a midpoint of 10 MH/s.
- Activity shows only aggregate readings from this run. A pool restart, counter reset or gap beyond ten seconds starts a new segment. A delayed feed freezes the artwork and retains the last reading. There are no per-worker details, fabricated share IDs or synthetic fallback.
- After both blocks, collection continues for six minutes to show work aging out. The harness then stops the local processes and removes its disposable state. Ctrl-C stops the local session early. Pausing the browser only freezes display updates.

## Repeat the acceptance check

Run `bun run regtest:verify` with the same binary. This starts a fresh pool, uses the same port 5191 and drives a real Chrome tab. It checks the initial zero baseline, first confirmed block, rendered rate and Ambient display. It waits for a complete five-minute window, verifies history, stops the collector process and starts a new collector after the second block is confirmed on the same connection. It checks that prior measurements survived the restart. The browser must show delayed data, then recover to two accepted shares without inventing a rate across the gap. Screenshots are saved under `output/playwright/regtest-*.png`.

The local runner exposes only the compiled site and five read-only aggregate snapshots on loopback. The raw pool API is separate and includes private data. Never proxy it through a public website or publish raw logs.

## Browse saved readings without mining

Run `bun run regtest:history` after a rehearsal and open [one hour of saved history](http://127.0.0.1:5192/?range=1H). This command rebuilds the exports from SQLite and serves that capture on loopback. It starts neither Core nor a worker. Restart this viewer to include a later run. An empty store produces an empty chart.

Select 1H, 6H, 24H or 7D in Overview or Ambient. Each range ends at the most recent sample and includes up to 361 points. Use the arrow keys to inspect a reading. Select **Fit readings** to enlarge a short run while preserving gaps, then **Full range** to return. During a live run select Refresh history to load newer measurements. The archive uses only complete five-minute and one-hour windows. Blank portions are missing data. The one-hour average and share count can stay unavailable for an entire short rehearsal.

The private collector stores accepted aggregate counters in `output/hydrapool-stats/strict-regtest.sqlite` for seven days. It prunes old samples on startup and collection. A fresh pool starts a distinct segment within the same local regtest history. Each chart reads `/stats/history/<range>.json`. The live display reads `/stats/regtest.json`. Both are static exports of the collector's observations. The HTTP server never serves the SQLite files. Keep this directory local and out of Git.
