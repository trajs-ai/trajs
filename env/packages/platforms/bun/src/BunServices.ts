import type { CommandEnv, ProcessEnv, PtyEnv, ShellEnv } from "@trajs/env";
import { Layer } from "effect";

import * as BunCommandEnv from "#/BunCommandEnv.ts";
import * as BunProcessEnv from "#/BunProcessEnv.ts";
import * as BunPtyEnv from "#/BunPtyEnv.ts";
import * as BunShellEnv from "#/BunShellEnv.ts";

export const BunProcessLayers: Layer.Layer<
  CommandEnv.CommandEnv | ProcessEnv.ProcessEnv | PtyEnv.PtyEnv | ShellEnv.ShellEnv
> = Layer.mergeAll(BunCommandEnv.layer, BunProcessEnv.layer, BunPtyEnv.layer, BunShellEnv.layer);
