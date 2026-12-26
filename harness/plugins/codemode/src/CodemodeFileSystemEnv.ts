import type * as Env from "@trajs/env/FileSystemEnv";
import { Context } from "effect";

export type CodemodeFileSystemEnv = Env.FileSystemEnv;

export const CodemodeFileSystemEnv = Context.Service<CodemodeFileSystemEnv, CodemodeFileSystemEnv>(
  "@trajs/harness-codemode/CodemodeFileSystemEnv",
);
