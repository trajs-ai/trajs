import { type Context, Schema } from "effect";

import type { CommandEnv } from "#/CommandEnv.ts";
import type { FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";

export const SandboxId = Schema.String.pipe(Schema.brand("SandboxId"));

export type SandboxId = typeof SandboxId.Type;

export interface Sandbox {
  readonly id: SandboxId;
  readonly services: Context.Context<FileSystemEnv | FileHandleEnv | CommandEnv>;
}
