import { Context } from "effect";

type Wasm = typeof globalThis extends { WebAssembly: { Module: { prototype: infer M } } }
  ? Uint8Array | M
  : Uint8Array;

export interface Program {
  readonly id: string;
  readonly wasm: Wasm;
}

type Run = (
  input: string,
  call: (request: Array<string | number | Uint8Array>) => Promise<number | Uint8Array>,
  signal: AbortSignal,
) => Promise<number>;

export interface WasmRuntime {
  readonly prepare: (
    program: Program,
    adapter: { readonly id: string; readonly source: string },
  ) => Promise<Run>;
}

export const WasmRuntime = Context.Service<WasmRuntime, WasmRuntime>("@trajs/env/WasmRuntime");
