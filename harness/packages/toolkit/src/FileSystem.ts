import { ToolExtension, ToolExtensionKit, Toolkit } from "@trajs/core";
import { type FileSystemError, FileSystemEnv } from "@trajs/env";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import { VersionedSchema } from "@trajs/utils";
import { Effect, Layer, Schema, SchemaGetter, Stream } from "effect";
import * as McpServer from "effect/ai/McpServer";

const packageName = "@trajs/harness-toolkit";

const ReadFileParameters = Schema.Struct({
  version: Schema.tag("1.0.0"),
  path: Schema.String,
}).pipe(
  VersionedSchema.make,
  VersionedSchema.upgrade(
    (fields) => ({
      ...fields,
      version: Schema.tag("1.1.0"),
      encoding: Schema.optional(Schema.String),
    }),
    {
      decode: SchemaGetter.transform((previous) => ({
        ...previous,
        version: "1.1.0" as const,
      })),
    },
  ),
);

const ReadFileSuccess = Schema.Struct({
  version: Schema.tag("1.0.0"),
  content: Schema.String,
}).pipe(VersionedSchema.make);

const ReadFileFailure = Schema.Struct({
  version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ReadFile = new ToolExtension.ToolExtension({
  packageName,
  id: "read_file",
  description: "Read a UTF-8 text file.",
  parameters: ReadFileParameters,
  success: ReadFileSuccess,
  failure: ReadFileFailure,
  failureMode: "return",
});

const WriteFileParameters = Schema.Struct({
  version: Schema.tag("1.0.0"),
  path: Schema.String,
  content: Schema.String,
}).pipe(VersionedSchema.make);

const WriteFileSuccess = Schema.Struct({ version: Schema.tag("1.0.0") }).pipe(VersionedSchema.make);

const WriteFileFailure = Schema.Struct({
  version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const WriteFile = new ToolExtension.ToolExtension({
  packageName,
  id: "write_file",
  description: "Write a UTF-8 text file.",
  parameters: WriteFileParameters,
  success: WriteFileSuccess,
  failure: WriteFileFailure,
  failureMode: "return",
});

const ListDirectoryParameters = Schema.Struct({
  version: Schema.tag("1.0.0"),
  path: Schema.String,
}).pipe(VersionedSchema.make);

const ListDirectorySuccess = Schema.Struct({
  version: Schema.tag("1.0.0"),
  entries: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      type: Schema.Literals(["file", "directory"]),
    }),
  ),
}).pipe(VersionedSchema.make);

const ListDirectoryFailure = Schema.Struct({
  version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ListDirectory = new ToolExtension.ToolExtension({
  packageName,
  id: "list_directory",
  description: "List entries in a directory.",
  parameters: ListDirectoryParameters,
  success: ListDirectorySuccess,
  failure: ListDirectoryFailure,
  failureMode: "return",
});

const MakeDirectoryParameters = Schema.Struct({
  version: Schema.tag("1.0.0"),
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
}).pipe(VersionedSchema.make);

const MakeDirectorySuccess = Schema.Struct({ version: Schema.tag("1.0.0") }).pipe(
  VersionedSchema.make,
);

const MakeDirectoryFailure = Schema.Struct({
  version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const MakeDirectory = new ToolExtension.ToolExtension({
  packageName,
  id: "make_directory",
  description: "Create a directory.",
  parameters: MakeDirectoryParameters,
  success: MakeDirectorySuccess,
  failure: MakeDirectoryFailure,
  failureMode: "return",
});

const RemoveParameters = Schema.Struct({
  version: Schema.tag("1.0.0"),
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
}).pipe(VersionedSchema.make);

const RemoveSuccess = Schema.Struct({ version: Schema.tag("1.0.0") }).pipe(VersionedSchema.make);

const RemoveFailure = Schema.Struct({
  version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const Remove = new ToolExtension.ToolExtension({
  packageName,
  id: "remove",
  description: "Remove a file or directory.",
  parameters: RemoveParameters,
  success: RemoveSuccess,
  failure: RemoveFailure,
  failureMode: "return",
});

const failureOf = (error: FileSystemError) => ({
  version: "1.0.0" as const,
  message: error.message,
});

export const fileSystemKit = ToolExtensionKit.make(
  ReadFile,
  WriteFile,
  ListDirectory,
  MakeDirectory,
  Remove,
);

const toolkit = ToolExtensionKit.toToolkit(fileSystemKit);

export const handlers = fileSystemKit.toLayer(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystemEnv.FileSystem;
    const encoder = new TextEncoder();

    return {
      read_file: ({ path, encoding }) =>
        fileSystem.read(path).pipe(
          Stream.decodeText({ encoding }),
          Stream.mkString,
          Effect.map((content) => ({
            version: "1.0.0" as const,
            content,
          })),
          Effect.mapError(failureOf),
        ),
      write_file: ({ path, content }) =>
        fileSystem
          .write(path, encoder.encode(content))
          .pipe(Effect.as({ version: "1.0.0" as const }), Effect.mapError(failureOf)),
      list_directory: ({ path }) =>
        fileSystem.readDirectory(path).pipe(
          Effect.map((entries) => ({
            version: "1.0.0" as const,
            entries,
          })),
          Effect.mapError(failureOf),
        ),
      make_directory: ({ path, recursive }) =>
        fileSystem
          .makeDirectory(path, { recursive })
          .pipe(Effect.as({ version: "1.0.0" as const }), Effect.mapError(failureOf)),
      remove: ({ path, recursive }) =>
        fileSystem
          .remove(path, { recursive })
          .pipe(Effect.as({ version: "1.0.0" as const }), Effect.mapError(failureOf)),
    };
  }),
);

export const plugin = ToolPlugin.make(packageName, "file-system", fileSystemKit).pipe(
  Effect.provide(handlers),
);

const mcpToolkit = Toolkit.make(
  toolkit.tools.read_file.setParameters(toolkit.tools.read_file.parametersSchema.self),
  toolkit.tools.write_file.setParameters(toolkit.tools.write_file.parametersSchema.self),
  toolkit.tools.list_directory.setParameters(toolkit.tools.list_directory.parametersSchema.self),
  toolkit.tools.make_directory.setParameters(toolkit.tools.make_directory.parametersSchema.self),
  toolkit.tools.remove.setParameters(toolkit.tools.remove.parametersSchema.self),
);

export const mcp = McpServer.toolkit(mcpToolkit).pipe(Layer.provide(handlers));
