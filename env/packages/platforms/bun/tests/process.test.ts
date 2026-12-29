import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { test } from "vite-plus/test";

const run = promisify(execFile);
const fixture = fileURLToPath(new URL("./process.ts", import.meta.url));

test.each(["process", "command", "shell"])("Bun %s layer", async (name) => {
  await run("bun", [fixture, name]);
});

test.skipIf(process.platform === "win32")("Bun PTY layer", async () => {
  await run("bun", [fixture, "pty"]);
});
