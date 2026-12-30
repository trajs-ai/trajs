import { Context, Schema, Stream } from "effect";

import { type FileSystemError, FileType } from "#/FileSystemEnv.ts";

export type WatchEvent =
  | Readonly<{ _tag: "Created"; path: string; type?: FileType }>
  | Readonly<{ _tag: "Modified"; path: string; type?: FileType }>
  | Readonly<{ _tag: "Deleted"; path: string }>
  | Readonly<{ _tag: "Renamed"; from: string; to: string }>;

type WatchEventEncoded = WatchEvent;

const EntryFields = {
  path: Schema.String,
  type: Schema.optionalKey(FileType),
} as const;

export const WatchEvent: Schema.TaggedUnion<{
  readonly Created: Schema.TaggedStruct<"Created", typeof EntryFields>;
  readonly Modified: Schema.TaggedStruct<"Modified", typeof EntryFields>;
  readonly Deleted: Schema.TaggedStruct<"Deleted", { readonly path: Schema.String }>;
  readonly Renamed: Schema.TaggedStruct<
    "Renamed",
    { readonly from: Schema.String; readonly to: Schema.String }
  >;
}> = Schema.TaggedUnion({
  Created: EntryFields,
  Modified: EntryFields,
  Deleted: { path: Schema.String },
  Renamed: { from: Schema.String, to: Schema.String },
}).annotate({ identifier: "WatchEvent" }) satisfies Schema.Codec<WatchEvent, WatchEventEncoded>;

export interface WatchOptions {
  readonly recursive?: boolean | undefined;
}

export interface FileSystemWatchEnv {
  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, FileSystemError>;
}

export const FileSystemWatchEnv = Context.Service<FileSystemWatchEnv, FileSystemWatchEnv>(
  "@trajs/env/FileSystemWatchEnv",
);

export const watch = (
  path: string,
  options?: WatchOptions,
): Stream.Stream<WatchEvent, FileSystemError, FileSystemWatchEnv> =>
  FileSystemWatchEnv.useSync((fileSystem) => fileSystem.watch(path, options)).pipe(Stream.unwrap);
