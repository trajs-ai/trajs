import { Context, Effect, FileSystem as EffectFileSystem, Layer, Stream } from "effect";

import type { FileSystemError } from "#/FileSystemError.ts";
import type { WatchEvent, WatchEventType } from "#/FileSystemTypes.ts";
import * as internal from "#/internal/file-system-error.ts";

export interface WatchOptions {
  // Changes below the directory are reported as well.
  readonly recursive?: boolean | undefined;
}

export interface FileSystemWatch {
  // A watch states a directory and reports the entries that appear, change, and
  // disappear in it. A platform may report one change more than once, and the
  // stream ends when the host stops watching.
  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, FileSystemError>;
}

export const FileSystemWatch = Context.Service<FileSystemWatch, FileSystemWatch>()(
  "@trajs/env/FileSystemWatch",
);

// effect states the change an event reports in its tag.
const eventTypes: Readonly<Record<EffectFileSystem.WatchEvent["_tag"], WatchEventType>> = {
  Create: "created",
  Update: "updated",
  Remove: "removed",
};

// A host provides effect's `FileSystem`, and this layer adapts its watch.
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

// A stream settles the service when it runs, so a caller passes the service to
// the run rather than to the call that states the path.
export const watch = (
  path: string,
  options?: WatchOptions,
): Stream.Stream<WatchEvent, FileSystemError, FileSystemWatch> =>
  FileSystemWatch.use((fileSystemWatch) =>
    Effect.succeed(fileSystemWatch.watch(path, options)),
  ).pipe(Stream.unwrap);
