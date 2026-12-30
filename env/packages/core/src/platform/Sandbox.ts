import { type Context, Schema } from "effect";

import type { CommandEnv } from "#/CommandEnv.ts";

export const SandboxId = Schema.String.pipe(Schema.brand("SandboxId"));

export type SandboxId = typeof SandboxId.Type;

export interface Sandbox {
  readonly id: SandboxId;
  readonly services: Context.Context<CommandEnv>;
}
