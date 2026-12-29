import { WasmRuntime } from "@trajs/env";
import { Layer, Predicate } from "effect";

const bootstrap = `
const call = (request) => new Promise((resolve) => {
  process.once("message", resolve);
  process.send(request);
});

process.once("message", async ({ wasm, input }) => {
  try {
    const module = await WebAssembly.compile(wasm);
    process.send(await run(module, input, call));
  } catch (error) {
    process.send(String(error));
  }
});
`;

export const layer: Layer.Layer<WasmRuntime.WasmRuntime> = Layer.succeed(WasmRuntime.WasmRuntime, {
  prepare: async (program, { source }) => {
    if (!(program.wasm instanceof Uint8Array)) throw new Error("Bun Wasm requires program bytes");
    const script = source + bootstrap;
    const wasm = Uint8Array.from(program.wasm);

    if (!WebAssembly.validate(wasm)) throw new Error("Invalid WebAssembly module");

    return async (input, call, signal) => {
      signal.throwIfAborted();

      const { promise, resolve, reject } = Promise.withResolvers<number>();

      const child = Bun.spawn([process.execPath, "-e", script], {
        env: {},
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
        signal,
        killSignal: "SIGKILL",
        async ipc(message: number | string | Parameters<typeof call>[0], runner) {
          if (Predicate.isNumber(message)) return resolve(message);

          if (Predicate.isString(message)) return reject(new Error(message));

          try {
            signal.throwIfAborted();
            runner.send(await call(message));
          } catch (cause) {
            reject(cause);
          }
        },
        onDisconnect() {
          reject(signal.reason ?? new Error("Wasm runner disconnected without a status"));
        },
      });

      try {
        child.send({ wasm, input });

        return await promise;
      } finally {
        if (child.exitCode === null && !child.killed) child.kill("SIGKILL");
        await child.exited;
      }
    };
  },
});
