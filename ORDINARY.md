# Ordinary solo pool dashboard

The private dashboard consumes the [Hydrapool ordinary export](https://github.com/bright-builds-llc/hydrapool/blob/752456b0a8705d9d75e9797ead75d282b2971993/scripts/stats/ORDINARY.md) through a local, read-only server. Live counters use version 3. Historical windows use version 2. Both require the `ordinary-solo` profile and the network selected at build time.

## Try the automatic adjustment on regtest

Use the matching sibling checkouts, local tools and binary from [the regtest setup](REGTEST.md). The Hydrapool checkout must also include the `retarget` scenario. From the web checkout run the following command in a separate terminal.

```bash
(cd ../hydrapool-p1-port && bash scripts/p1/regtest.sh retarget)
```

The rehearsal starts an isolated local pool and collector and uses six CPU threads to find two strict shares. It waits at least four minutes for the server's adjustment timer. The verifier is bounded to 30 minutes. Mining times vary.

- During the run, use `bun run ordinary:regtest` and open [Overview](http://127.0.0.1:5193/). Select **Activity** to see the number of accepted shares and the sum of assigned difficulty per sampling interval. **Work only** hides intervals with no accepted shares.
- After the pool stops, use `bun run ordinary:history` and open [saved activity](http://127.0.0.1:5194/?view=activity). Run `bun run ordinary:verify` to check a completed retarget capture in desktop and mobile Chrome. The check expects one acceptance worth two units followed by one worth one unit. It also checks the displayed estimate and history.
- Press Ctrl-C to stop the viewer. Neither viewer starts mining. Leave the capture under the Hydrapool checkout's ignored `target/ordinary-regtest` directory. The latest stream covers a single continuous segment of up to 241 observations. Long-range history covers up to seven days.

## Data boundaries

The reader serves a local build, `/stats/ordinary.json` and four predefined history files. It does not proxy Hydrapool's raw API. Point `ORDINARY_STATS_DIR` at the private exporter root, the parent of `collector-<network>/`. The directory, collector directory, snapshots directory and aggregate files must be owner-only and belong to the viewer's account. Keep each source in its own directory. Live observations older than 60 seconds show as delayed. Archive views keep the original timestamps.

For an authorized, isolated mainnet source, `bun run ordinary:mainnet` requires an explicit local `ORDINARY_STATS_DIR`. It reads files only. No command here starts a mainnet pool or changes the deployed website. The ordinary builds stay in `output/`. Production `dist/` continues to use the synthetic feed, and the fixed-difficulty P1 builds continue to reject ordinary snapshots.

Rates are derived from assigned difficulty over the observed interval. The first five minutes can show a labeled short estimate. Completed rates, one-hour trends and hourly counts come from the collector. Counters use decimal strings through the network boundary and exact integer subtraction. The best achieved difficulty is a separate statistic.

## Private AWS delivery check

The infrastructure rehearsal fetches one complete generation through an authenticated reader. It runs `bun aws-rehearsal-proof.ts DIRECTORY retarget` for captured or fresh work and `bun aws-rehearsal-proof.ts DIRECTORY week` for the separate seven-day fixture. Neither test connects the public website to AWS statistics. The browser can only request the five allowlisted projections from a temporary loopback origin.

To inspect a verified two-block result after the temporary stack is gone, build the local viewer with `bunx --no-install vite build --mode ordinary-regtest --outDir output/aws-rehearsal` and run `bun aws-rehearsal-view.ts DIRECTORY`. Supply the private window's flat `retarget` export directory. Open [saved AWS activity](http://127.0.0.1:5195/?view=activity). The viewer validates network, mode, timestamp, work deltas and rates before serving a frozen copy. Stop it with Ctrl-C. Never publish the private window or use a real operator's data as a fixture.

For the measured hour, run `bun aws-rehearsal-proof.ts DIRECTORY hour` or `bun aws-rehearsal-view.ts DIRECTORY hour` against the private `hour/` directory. The [saved hour](http://127.0.0.1:5196/?range=1H) uses `observations.json` for verification only. It serves the same five projections as the local archive.

## Authenticated edge rehearsal

Use a separate staging distribution with restricted viewer access for the entire site. Build the isolated client with `VITE_POOL_BUNDLE=1 bunx --no-install vite build --mode ordinary-regtest --outDir output/private-hosted`. The flag is ignored outside ordinary regtest mode. Keep credentials out of the build.

Every 15 seconds the browser requests `/stats/pool.json` on the same origin. The response must carry `X-Stats-Source: live` and exactly five keys, `ordinary.json`, `1H.json`, `6H.json`, `24H.json` and `7D.json`. The latest sample and all four history tails must agree. Selecting a range reads that same publication. A failed request preserves the last good readings, which become delayed after 60 seconds.

The operator supplies a short-lived CloudFront cookie set to `bun edge-proof.ts` over standard input as JSON with an HTTPS `origin` and a `cookies` object keyed by cookie name. Use the exact distribution origin without a trailing slash. Never pass credentials as command arguments or save them in logs. The check requires anonymous HTTP 403 responses for the page and statistics, then verifies the signed dashboard in Chrome at 1,366 and 390 pixels. Run it with a sample under 35 seconds old, or use `--delayed` during an intentional suspension once the retained reading is more than 60 seconds old.

To check recovery on the running private distribution, pipe the same short-lived input to `bun edge-recovery.ts`. The check removes cookies from a single browser context, confirms a real 403 leaves the counters visible with an unavailable notice, restores credentials, then requires a newer reading from the same pool process.

## Offline mainnet qualification

Run `bun mainnet-fixture-proof.ts /absolute/path/to/bundle.json` from this repository with Chrome installed. Supply an owner-only JSON file with exactly two fields, `fixture` set to `true` and `bundle` containing the five projections. The live reader rejects this wrapper, and the proof rejects an unmarked publication. Each projection must be labeled `ordinary-solo` and `mainnet`. The proof expects a full trailing hour of 241 readings with a measured trend. Keep this fixture outside the web build and the repository.

The proof builds a temporary client and intercepts every browser request offline. A persistent **OFFLINE FIXTURE · Simulated mainnet data** banner identifies the test. Only the proof advances the browser clock from the last sample. Chrome checks Overview, Ambient, four historical ranges and Activity at 1,366 and 390 pixels. It compares both minute and sample CSV downloads with the original counters. It tests denied access, delayed readings, mixed publications, unexpected metadata, a wrong network and recovery. This checks the client without starting a host, contacting CloudFront, using credentials or establishing live mainnet results.

The private client requires both `--mode ordinary-mainnet` and `VITE_POOL_BUNDLE=private-mainnet` at build time. The regtest setting `VITE_POOL_BUNDLE=1` only enables the regtest bundle. Neither flag enables a feed in the public build. To prepare a separate private artifact locally, run `VITE_POOL_BUNDLE=private-mainnet bunx --no-install vite build --mode ordinary-mainnet --outDir output/private-mainnet`. Keep that artifact out of the public deployment. It expects the same restricted origin and signed viewer access as the edge rehearsal. A mainnet publication older than 60 seconds is rejected. During interruptions a prior good reading remains visible with its original timestamp and a delayed indicator.

Run `scripts/pool-stats/day/rehearse` in the sibling infrastructure checkout to prepare and verify the offline day, including the browser test. Only after a separately approved private deployment, `bun edge-proof.ts --private-mainnet` and `bun edge-recovery.ts --private-mainnet` accept the same protected standard input as their regtest counterparts. The default remains regtest. The delayed cold-load option is regtest only because a stale private mainnet bundle must never initialize a new viewer.
