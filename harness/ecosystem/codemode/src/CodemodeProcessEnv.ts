import type * as Env from "@trajs/env/ProcessEnv";
import { Context } from "effect";

export type { ProcessHandle } from "@trajs/env/ProcessEnv";

export type { Command, ExitStatus } from "@trajs/env/ProcessTypes";

export type CodemodeProcessEnv = Env.ProcessEnv;

export const CodemodeProcessEnv = Context.Service<CodemodeProcessEnv, CodemodeProcessEnv>(
  "@trajs/harness-codemode/CodemodeProcessEnv",
);
