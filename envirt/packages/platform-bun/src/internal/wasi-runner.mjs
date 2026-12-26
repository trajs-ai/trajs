import { WASI } from "node:wasi";

const [, , path, root] = Bun.argv;

class WasiExit extends Error {
  constructor(code) {
    super();
    this.code = code & 255;
  }
}

process.once("message", async ({ args, env }) => {
  try {
    const wasi = new WASI({ version: "preview1", args, env, preopens: { "/": root } });
    const module = new WebAssembly.Module(await Bun.file(path).arrayBuffer());

    const instance = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: {
        // Go modules import sock_accept even when they never open a socket.
        sock_accept: () => 52, // ENOSYS
        ...wasi.wasiImport,
        proc_exit(code) {
          throw new WasiExit(code);
        },
      },
    });

    if (!instance.exports._start) throw new Error("Missing WASI _start export");

    wasi.start(instance);
    process.send(0);
  } catch (error) {
    process.send(error instanceof WasiExit ? error.code : String(error));
  } finally {
    process.disconnect();
  }
});
