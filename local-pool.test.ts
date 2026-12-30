import { expect, test } from "bun:test";
import { startCollector } from "./local-pool";
test("reject a non-port before starting a collector", async () => {
  await expect(startCollector(65536)).rejects.toThrow("Invalid local pool port");
});
