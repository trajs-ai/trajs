import { Worker } from "node:worker_threads";

import { WasmRuntime } from "@trajs/env";
import { Layer, Predicate } from "effect";

declare const WebAssembly: {
  readonly compile: (bytes: Uint8Array) => Promise<object>;
};

const bootstrap = `
const { parentPort, workerData } = require("node:worker_threads");
const send = (data) => parentPort.postMessage(data);
const call = (request) => new Promise((resolve) => {
  parentPort.once("message", resolve);
  send(request);
});

run(workerData.wasm, workerData.input, call).then(send, (error) => send(String(error)));
`;

export const layer: Layer.Layer<WasmRuntime.WasmRuntime> = Layer.succeed(WasmRuntime.WasmRuntime, {
  prepare: async (program, { source }) => {
    const script = source + bootstrap;

    const wasm =
      program.wasm instanceof Uint8Array ? await WebAssembly.compile(program.wasm) : program.wasm;

    return async (input, call, signal) => {
      signal.throwIfAborted();

      const worker = new Worker(script, {
        eval: true,
        execArgv: [],
        env: {},
        workerData: { wasm, input },
      });

      try {
        return await new Promise<number>((resolve, reject) => {
          const cancel = () => reject(signal.reason);
          signal.addEventListener("abort", cancel, { once: true });
          worker.once("error", reject);
          worker.once("exit", (code) => {
            signal.removeEventListener("abort", cancel);
            reject(new Error("Wasm worker exited without a status: " + code));
          });
          worker.on("message", async (message: number | string | Parameters<typeof call>[0]) => {
            if (Predicate.isNumber(message)) return resolve(message);

            if (Predicate.isString(message)) return reject(new Error(message));

            try {
              signal.throwIfAborted();
              worker.postMessage(await call(message));
            } catch (cause) {
              reject(cause);
            }
          });
        });
      } finally {
        await worker.terminate();
      }
    };
  },
});
