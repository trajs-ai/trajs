import { Context, Effect, FileSystem as EffectFileSystem, Layer, Stream } from "effect";

import type { FileSystemError } from "#/FileSystemError.ts";
import type { WatchEvent, WatchEventType } from "#/FileSystemTypes.ts";
import * as internal from "#/internal/file-system-error.ts";

export interface WatchOptions {
  readonly recursive?: boolean | undefined;
}

export interface FileSystemWatchEnv {
  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, FileSystemError>;
}

export const FileSystemWatchEnv = Context.Service<FileSystemWatchEnv, FileSystemWatchEnv>()(
  "@trajs/env/FileSystemWatchEnv",
);

const eventTypes: Readonly<Record<EffectFileSystem.WatchEvent["_tag"], WatchEventType>> = {
  Create: "created",
  Update: "updated",
  Remove: "removed",
};

export const layer: Layer.Layer<FileSystemWatchEnv, never, EffectFileSystem.FileSystem> =
  Layer.effect(
    FileSystemWatchEnv,
    Effect.gen(function* () {
      const host = yield* EffectFileSystem.FileSystem;

      return {
        watch: (path, options) =>
          host.watch(path, options).pipe(
            Stream.mapError(internal.errorOf(path)),
            Stream.map((event) => ({ type: eventTypes[event._tag], path: event.path })),
          ),
      };
    }),
  );

export const watch = (
  path: string,
  options?: WatchOptions,
): Stream.Stream<WatchEvent, FileSystemError, FileSystemWatchEnv> =>
  FileSystemWatchEnv.use((fileSystemWatch) =>
    Effect.succeed(fileSystemWatch.watch(path, options)),
  ).pipe(Stream.unwrap);
