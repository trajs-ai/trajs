import { Context, Effect, FileSystem as EffectFileSystem, Layer, Stream } from "effect";

import type { FileSystemError } from "#/FileSystemError.ts";
import type { WatchEvent, WatchEventType } from "#/FileSystemTypes.ts";
import * as internal from "#/internal/file-system-error.ts";

export interface WatchOptions {
  readonly recursive?: boolean | undefined;
}

export interface FileSystemWatch {
  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, FileSystemError>;
}

export const FileSystemWatch = Context.Service<FileSystemWatch, FileSystemWatch>()(
  "@trajs/env/FileSystemWatch",
);

const eventTypes: Readonly<Record<EffectFileSystem.WatchEvent["_tag"], WatchEventType>> = {
  Create: "created",
  Update: "updated",
  Remove: "removed",
};

export const layer: Layer.Layer<FileSystemWatch, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileSystemWatch,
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
): Stream.Stream<WatchEvent, FileSystemError, FileSystemWatch> =>
  FileSystemWatch.use((fileSystemWatch) =>
    Effect.succeed(fileSystemWatch.watch(path, options)),
  ).pipe(Stream.unwrap);
