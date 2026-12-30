import { restoreHistory, serveLocal } from "./local-pool";

const server = serveLocal(5192, "archive");
await restoreHistory();
console.log(`Saved local Hydrapool readings: ${server.url.href}?range=1H — offline, no mining`);
