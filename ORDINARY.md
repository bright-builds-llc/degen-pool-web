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
