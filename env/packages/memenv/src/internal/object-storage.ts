import type { ObjectStorageEnv } from "@trajs/env";
import { Effect, Stream } from "effect";

import type { Storage } from "#/internal/storage.ts";

export const make = (_storage: Storage): ObjectStorageEnv.ObjectStorage => ({
  stat: () => Effect.die("ObjectStorage.stat not implemented"),
  list: () => Stream.die("ObjectStorage.list not implemented"),
  get: () => Effect.die("ObjectStorage.get not implemented"),
  write: () => Effect.die("ObjectStorage.write not implemented"),
  remove: () => Effect.die("ObjectStorage.remove not implemented"),
});
