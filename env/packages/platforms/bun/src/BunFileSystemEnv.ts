import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import { FileHandleEnv, FileSystemEnv } from "@trajs/env";
import { Layer } from "effect";

export const layerFileSystem: Layer.Layer<FileSystemEnv.FileSystemEnv> = FileSystemEnv.layer.pipe(
  Layer.provide(BunFileSystem.layer),
);

export const layerFileHandle: Layer.Layer<FileHandleEnv.FileHandleEnv> = FileHandleEnv.layer.pipe(
  Layer.provide(BunFileSystem.layer),
);

export const layer: Layer.Layer<FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv> =
  Layer.merge(FileSystemEnv.layer, FileHandleEnv.layer).pipe(Layer.provide(BunFileSystem.layer));
