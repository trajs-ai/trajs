import { CommandEnv } from "@trajs/env";
import { Layer } from "effect";

import * as NodeProcessEnv from "#/NodeProcessEnv.ts";

export const layer: Layer.Layer<CommandEnv.CommandEnv> = CommandEnv.layer.pipe(
  Layer.provide(NodeProcessEnv.layer),
);
