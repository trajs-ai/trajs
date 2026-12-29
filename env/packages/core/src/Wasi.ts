import { Layer } from "effect";

import type { FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import * as internal from "#/internal/wasi/process.ts";
import * as ProcessEnv from "#/ProcessEnv.ts";
import type { Program, WasmRuntime } from "#/WasmRuntime.ts";

export const layer = (
  name: string,
  program: Program,
): Layer.Layer<
  ProcessEnv.ProcessEnv,
  ProcessEnv.ProcessError,
  WasmRuntime | FileSystemEnv | FileHandleEnv
> => Layer.effect(ProcessEnv.ProcessEnv, internal.bind(name, program));
