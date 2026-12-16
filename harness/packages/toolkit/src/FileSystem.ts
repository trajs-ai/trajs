import { ToolExtension, ToolExtensionKit, Toolkit } from "@trajs/core";
import { type FileSystemError, FileSystemEnv } from "@trajs/env";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import { VersionedSchema } from "@trajs/utils";
import { Effect, Layer, Schema, Stream } from "effect";
import * as McpServer from "effect/ai/McpServer";

const packageName = "@trajs/harness-toolkit";

const Version = Schema.tag("1");

const Failure = Schema.Struct({
  version: Version,
  message: Schema.String,
}).pipe(VersionedSchema.make);

const Empty = Schema.Struct({ version: Version }).pipe(VersionedSchema.make);

const failureOf = (error: FileSystemError) => ({
  version: "1" as const,
  message: error.message,
});

const ReadFile = ToolExtension.make({
  packageName,
  id: "read_file",
  description: "Read a UTF-8 text file.",
  parameters: Schema.Struct({
    version: Version,
    path: Schema.String,
  }).pipe(VersionedSchema.make),
  success: Schema.Struct({
    version: Version,
    content: Schema.String,
  }).pipe(VersionedSchema.make),
  failure: Failure,
  failureMode: "return",
});

const WriteFile = ToolExtension.make({
  packageName,
  id: "write_file",
  description: "Write a UTF-8 text file.",
  parameters: Schema.Struct({
    version: Version,
    path: Schema.String,
    content: Schema.String,
  }).pipe(VersionedSchema.make),
  success: Empty,
  failure: Failure,
  failureMode: "return",
});

export const kit = ToolExtensionKit.make(ReadFile, WriteFile);

const toolkit = ToolExtensionKit.toToolkit(kit);

export const handlers = toolkit.toLayer(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystemEnv.FileSystem;
    const encoder = new TextEncoder();

    return {
      read_file: ({ path }) =>
        fileSystem.read(path).pipe(
          Stream.decodeText(),
          Stream.mkString,
          Effect.map((content) => ({
            version: "1" as const,
            content,
          })),
          Effect.mapError(failureOf),
        ),
      write_file: ({ path, content }) =>
        fileSystem
          .write(path, encoder.encode(content))
          .pipe(Effect.as({ version: "1" as const }), Effect.mapError(failureOf)),
    };
  }),
);

export const plugin = ToolPlugin.make(
  packageName,
  "file-system",
)(kit).pipe(Effect.provide(handlers));

const mcpToolkit = Toolkit.make(
  toolkit.tools.read_file.setParameters(toolkit.tools.read_file.parametersSchema.self),
  toolkit.tools.write_file.setParameters(toolkit.tools.write_file.parametersSchema.self),
);

export const mcp = McpServer.toolkit(mcpToolkit).pipe(Layer.provide(handlers));
