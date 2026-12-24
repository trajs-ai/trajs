import type {
  FileHandleEnv,
  FileSystemEnv,
  FileSystemWatchEnv,
  ObjectStorageEnv,
  ObjectStorageWriteEnv,
  ProcessEnv,
  PtyEnv,
} from "@trajs/env";
import { Context, Effect, Effectable } from "effect";

export type Env =
  | FileHandleEnv.FileHandle
  | FileSystemEnv.FileSystem
  | FileSystemWatchEnv.FileSystemWatch
  | ObjectStorageEnv.ObjectStorage
  | ObjectStorageWriteEnv.ObjectStorageWrite
  | ProcessEnv.Process
  | PtyEnv.Pty;

export abstract class Sandbox extends Effectable.Class<Context.Context<Env>> {
  abstract asEffect(): Effect.Effect<Context.Context<Env>>;
}

export interface Memenv {
  readonly create: Effect.Effect<Sandbox>;
}

export const Memenv = Context.Service<Memenv, Memenv>()("@trajs/env-memenv/Memenv");
