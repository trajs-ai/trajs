import { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Snapshot } from "@trajs/env-build";
import { Effect, Layer, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import * as Runtime from "#/Runtime.ts";

test("keeps a started environment alive for its scope", async () => {
  const snapshot = Snapshot.make({
    artifact: { reference: "example", digest: "v1" },
    start: { cmd: ["sleep", "infinity"] },
  });

  let closed = false;

  const process: ProcessEnv.ProcessEnv = {
    spawn: () => Effect.die("unused"),
  };

  const fileSystem: FileSystemEnv.FileSystemEnv = {
    stat: () => Effect.die("unused"),
    readDirectory: () => Effect.die("unused"),
    makeDirectory: () => Effect.die("unused"),
    remove: () => Effect.die("unused"),
    rename: () => Effect.die("unused"),
    read: () => Stream.die("unused"),
    write: () => Effect.die("unused"),
  };

  const fileHandle: FileHandleEnv.FileHandleEnv = {
    open: () => Effect.die("unused"),
  };

  const layer = Layer.succeed(
    Runtime.Runtime,
    Runtime.make(
      () =>
        Effect.succeed({
          id: "instance",
          process,
          fileSystem,
          fileHandle,
          wait: Effect.never,
          stop: Effect.sync(() => {
            closed = true;
          }),
        }),
      { capabilities: [] },
    ),
  );

  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const runtime = yield* Runtime.Runtime;
        const instance = yield* runtime.start(snapshot);

        expect(closed).toBe(false);
        expect(instance.process).toBe(process);
        expect(instance.fileSystem).toBe(fileSystem);
        expect(instance.fileHandle).toBe(fileHandle);
      }).pipe(Effect.provide(layer)),
    ),
  );

  expect(closed).toBe(true);
});
