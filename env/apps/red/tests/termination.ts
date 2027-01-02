import { existsSync, watch, writeFileSync } from "node:fs";

const directory = process.cwd();

watch(directory, () => {
  if (!existsSync(directory)) process.exit(1);

  if (existsSync("release")) {
    writeFileSync("released", "");
    process.exit(0);
  }
});

process.on("SIGTERM", () => writeFileSync("closing", ""));

process.on("SIGHUP", () => {});

writeFileSync("ready", String(process.pid));
