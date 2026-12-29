import type { CommandEnv } from "#/CommandEnv.ts";
import type { FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";

export interface Sandbox extends FileSystemEnv, FileHandleEnv, CommandEnv {
  readonly id: string;
}
