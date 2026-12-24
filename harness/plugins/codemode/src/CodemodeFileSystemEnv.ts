import type * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { Context } from "effect";

export type FileSystem = FileSystemEnv.FileSystem;

export const FileSystem = Context.Service<FileSystem, FileSystem>(
  "@trajs/harness-codemode/FileSystem",
);
