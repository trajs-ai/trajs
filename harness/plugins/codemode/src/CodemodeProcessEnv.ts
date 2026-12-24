import type * as ProcessEnv from "@trajs/env/ProcessEnv";
import { Context } from "effect";

export type { Command, Exit, ProcessHandle } from "@trajs/env/ProcessEnv";

export type Process = ProcessEnv.Process;

export const Process = Context.Service<Process, Process>("@trajs/harness-codemode/Process");
