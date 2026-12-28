import type { FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import type { ProcessEnv } from "#/ProcessEnv.ts";

export interface Sandbox extends FileSystemEnv, FileHandleEnv, ProcessEnv {
  readonly id: string;
}
