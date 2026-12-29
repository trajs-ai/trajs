import { CommandEnv } from "@trajs/env";
import { Layer } from "effect";

import * as BunProcessEnv from "#/BunProcessEnv.ts";

export const layer: Layer.Layer<CommandEnv.CommandEnv> = CommandEnv.layer.pipe(
  Layer.provide(BunProcessEnv.layer),
);
