import { resolve } from "node:path";
import { pool, serveDashboard } from "./local-pool";
import { captureOrdinary, ordinaryReader } from "./ordinary-reader";

const [, , network, option, ...rest] = process.argv;
if (
  (network !== "regtest" && network !== "mainnet") ||
  (option && option !== "--archive") ||
  rest.length
)
  throw Error("Expected regtest or mainnet and optional --archive");
const archive = option === "--archive";
const root = process.env.ORDINARY_STATS_DIR;
if (network === "mainnet" && !root)
  throw Error("Set ORDINARY_STATS_DIR to a dedicated local export directory");
const reader = ordinaryReader(resolve(root ?? `${pool}/target/ordinary-regtest`), network);
const server = serveDashboard(
  archive ? 5194 : 5193,
  archive ? "archive" : "live",
  `output/ordinary-${network}`,
  archive ? await captureOrdinary(reader) : reader,
);
console.log(
  `Private ordinary ${network} dashboard: ${server.url.href}${archive ? "?view=activity" : ""}`,
);
