import { PtyEnv } from "@trajs/env";
import { Layer } from "effect";

import * as internal from "#/internal/bun-pty-env.ts";

export const layer: Layer.Layer<PtyEnv.PtyEnv> = Layer.succeed(PtyEnv.PtyEnv, {
  open: internal.open,
});
