import { Layer } from "effect";

import * as CommandEnv from "#/CommandEnv.ts";
import type { FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import * as internal from "#/internal/wasi/process.ts";
import { ProcessEnv } from "#/ProcessEnv.ts";
import type { ProcessError } from "#/ProcessError.ts";
import type { Program, WasmRuntime } from "#/WasmRuntime.ts";

export const layer = (
  name: string,
  program: Program,
): Layer.Layer<
  ProcessEnv | CommandEnv.CommandEnv,
  ProcessError,
  WasmRuntime | FileSystemEnv | FileHandleEnv
> =>
  CommandEnv.layer.pipe(Layer.provideMerge(Layer.effect(ProcessEnv, internal.bind(name, program))));
