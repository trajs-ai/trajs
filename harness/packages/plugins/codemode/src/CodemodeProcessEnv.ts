import type * as Env from "@trajs/env/ProcessEnv";
import { Context } from "effect";

export type { Command, Exit, ProcessHandle } from "@trajs/env/ProcessEnv";

export type CodemodeProcessEnv = Env.ProcessEnv;

export const CodemodeProcessEnv = Context.Service<CodemodeProcessEnv, CodemodeProcessEnv>(
  "@trajs/harness-codemode/CodemodeProcessEnv",
);
