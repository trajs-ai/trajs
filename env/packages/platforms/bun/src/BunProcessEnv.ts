import { ProcessEnv } from "@trajs/env";
import { Layer } from "effect";

import * as internal from "#/internal/bun-process-env.ts";

export const layer: Layer.Layer<ProcessEnv.ProcessEnv> = Layer.succeed(ProcessEnv.ProcessEnv, {
  spawn: internal.spawn,
});
