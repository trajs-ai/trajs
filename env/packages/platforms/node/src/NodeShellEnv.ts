import { ShellEnv } from "@trajs/env";
import { Layer } from "effect";

import * as NodeProcessEnv from "#/NodeProcessEnv.ts";

export const layer = (options?: ShellEnv.LayerOptions): Layer.Layer<ShellEnv.ShellEnv> =>
  ShellEnv.layerProcessEnv(options).pipe(Layer.provide(NodeProcessEnv.layer));
