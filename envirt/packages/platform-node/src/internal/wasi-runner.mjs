import { readFileSync, writeFileSync } from "node:fs";
import { WASI } from "node:wasi";

const [, , path, root] = process.argv;

try {
  const { args, env } = JSON.parse(readFileSync(3, "utf8"));

  const wasi = new WASI({
    version: "preview1",
    args,
    env,
    preopens: { "/": root },
    stderr: 4,
    returnOnExit: true,
  });

  const module = new WebAssembly.Module(readFileSync(path));
  const instance = new WebAssembly.Instance(module, wasi.getImportObject());

  writeFileSync(5, Uint8Array.of(wasi.start(instance)));
} catch (error) {
  process.stderr.write(String(error) + "\n");
  process.exitCode = 1;
}
