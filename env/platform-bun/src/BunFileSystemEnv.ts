import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as FileHandleEnv from "@trajs/env/FileHandleEnv";
import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { Layer } from "effect";

export const layerFileSystem: Layer.Layer<FileSystemEnv.FileSystem> = FileSystemEnv.layer.pipe(
  Layer.provide(BunFileSystem.layer),
);

export const layerFileHandle: Layer.Layer<FileHandleEnv.FileHandle> = FileHandleEnv.layer.pipe(
  Layer.provide(BunFileSystem.layer),
);

export const layer: Layer.Layer<FileSystemEnv.FileSystem | FileHandleEnv.FileHandle> = Layer.merge(
  FileSystemEnv.layer,
  FileHandleEnv.layer,
).pipe(Layer.provide(BunFileSystem.layer));
