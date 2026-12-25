import type { FileSystemEnv } from "@trajs/env";
import { Effect, Stream } from "effect";

import type { Storage } from "#/internal/storage.ts";

export const make = (_storage: Storage): FileSystemEnv.FileSystem => ({
  stat: () => Effect.die("FileSystem.stat not implemented"),
  readDirectory: () => Effect.die("FileSystem.readDirectory not implemented"),
  makeDirectory: () => Effect.die("FileSystem.makeDirectory not implemented"),
  remove: () => Effect.die("FileSystem.remove not implemented"),
  rename: () => Effect.die("FileSystem.rename not implemented"),
  read: () => Stream.die("FileSystem.read not implemented"),
  write: () => Effect.die("FileSystem.write not implemented"),
});
