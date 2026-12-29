import { WasmRuntime } from "@trajs/env";
import { Layer } from "effect";

type Run = Awaited<ReturnType<WasmRuntime.WasmRuntime["prepare"]>>;

interface Loader {
  readonly get: (
    key: string,
    code: () => {
      compatibilityDate: string;
      mainModule: string;
      modules: {
        "runner.js": string;
        "program.wasm": { wasm: WasmRuntime.Program["wasm"] };
      };
      globalOutbound: null;
    },
  ) => { getEntrypoint(name: string): object };
}

interface Runner {
  run(input: Parameters<Run>[0], call: Parameters<Run>[1]): Promise<number> & Partial<Disposable>;
}

const bootstrap = `
import { WorkerEntrypoint } from "cloudflare:workers";
import wasm from "program.wasm";

export class Runner extends WorkerEntrypoint {
  run(input, call) {
    return run(wasm, input, call);
  }
}
`;

export const layer = (loader: Loader): Layer.Layer<WasmRuntime.WasmRuntime> =>
  Layer.succeed(WasmRuntime.WasmRuntime, {
    prepare: async (program, { source, id }) => {
      const key = JSON.stringify(["@trajs/env/wasm", id, program.id]);

      const worker = loader.get(key, () => ({
        compatibilityDate: "2026-12-01",
        mainModule: "runner.js",
        modules: {
          "runner.js": source + bootstrap,
          "program.wasm": { wasm: program.wasm },
        },
        globalOutbound: null,
      }));

      return async (input, call, signal) => {
        signal.throwIfAborted();

        // SAFETY: The loader receives the Runner implementation above.
        const runner = worker.getEntrypoint("Runner") as Runner;
        const pending = runner.run(input, call);

        return new Promise<number>((resolve, reject) => {
          const cancel = () => {
            try {
              pending[Symbol.dispose]?.();
              reject(signal.reason);
            } catch (cause) {
              reject(cause);
            }
          };

          signal.addEventListener("abort", cancel, { once: true });
          void pending
            .then(resolve, reject)
            .finally(() => signal.removeEventListener("abort", cancel));
        });
      };
    },
  });
