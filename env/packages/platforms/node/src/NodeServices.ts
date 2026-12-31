import type { ChildProcessSpawner, CommandEnv, ProcessEnv, PtyEnv, ShellEnv } from "@trajs/env";
import { Layer } from "effect";

import * as NodeCommandEnv from "#/NodeCommandEnv.ts";
import * as NodeProcessEnv from "#/NodeProcessEnv.ts";
import * as NodePtyEnv from "#/NodePtyEnv.ts";
import * as NodeShellEnv from "#/NodeShellEnv.ts";

export const NodeProcessLayers: Layer.Layer<
  | ChildProcessSpawner.ChildProcessSpawner
  | CommandEnv.CommandEnv
  | ProcessEnv.ProcessEnv
  | PtyEnv.PtyEnv
  | ShellEnv.ShellEnv
> = Layer.mergeAll(
  NodeCommandEnv.layer,
  NodeProcessEnv.layer,
  NodePtyEnv.layer,
  NodeShellEnv.layer(),
);
