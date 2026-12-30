import { prepareArchive } from "./aws-rehearsal-proof";
import { serveDashboard } from "./local-pool";

// Only observed work is eligible for the viewer. The week replay is test-only.
const [, , folder, scenario = "retarget", ...extra] = process.argv;
if (!folder || extra.length || (scenario !== "retarget" && scenario !== "hour")) {
  console.error("Usage: bun aws-rehearsal-view.ts DIRECTORY [retarget|hour]");
  process.exitCode = 1;
} else {
  try {
    const { read } = await prepareArchive(folder, scenario);
    const server = serveDashboard(
      scenario === "hour" ? 5196 : 5195,
      "archive",
      "output/aws-rehearsal",
      read,
    );
    const view = scenario === "hour" ? "?range=1H" : "?view=activity";
    console.log(`Verified AWS capture on loopback at ${server.url.href}${view}`);
  } catch {
    console.error("Could not verify the capture or start the loopback viewer.");
    process.exitCode = 1;
  }
}
