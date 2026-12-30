import { prepareArchive } from "./aws-rehearsal-proof";
import { serveDashboard } from "./local-pool";

// Feed only the accepted retarget capture to the saved-regtest UI. The week
// fixture belongs to the test suite and must never look like observed work.
const [, , folder, ...extra] = process.argv;
if (!folder || extra.length) throw Error("Expected the downloaded retarget directory");
const { read } = await prepareArchive(folder, "retarget");
const server = serveDashboard(5195, "archive", "output/aws-rehearsal", read);
console.log(`Verified AWS capture on loopback at ${server.url.href}?view=activity`);
