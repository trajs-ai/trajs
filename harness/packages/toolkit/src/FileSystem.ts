import { ToolExtension, ToolExtensionKit, Toolkit } from "@trajs/core";
import { type FileSystemError, FileSystemEnv } from "@trajs/env";
import * as ToolkitPlugin from "@trajs/harness/ToolkitPlugin";
import { VersionedSchema } from "@trajs/utils";
import { Effect, Layer, Schema, SchemaGetter, Stream } from "effect";
import * as McpServer from "effect/ai/McpServer";

const packageName = "@trajs/harness-toolkit";

const ReadFileParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  path: Schema.String,
}).pipe(
  VersionedSchema.make,
  VersionedSchema.upgrade(
    (fields) => ({
      ...fields,
      _version: Schema.tag("1.1.0"),
      encoding: Schema.optional(Schema.String),
    }),
    {
      decode: SchemaGetter.transform((previous) => ({
        ...previous,
        _version: "1.1.0" as const,
      })),
    },
  ),
);

const ReadFileSuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  content: Schema.String,
}).pipe(VersionedSchema.make);

const ReadFileFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ReadFile = ToolExtension.make({
  packageName,
  id: "read_file",
  description: "Read a UTF-8 text file.",
  parameters: ReadFileParameters,
  success: ReadFileSuccess,
  failure: ReadFileFailure,
  failureMode: "return",
});

const WriteFileParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  path: Schema.String,
  content: Schema.String,
}).pipe(VersionedSchema.make);

const WriteFileSuccess = Schema.Struct({ _version: Schema.tag("1.0.0") }).pipe(
  VersionedSchema.make,
);

const WriteFileFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const WriteFile = ToolExtension.make({
  packageName,
  id: "write_file",
  description: "Write a UTF-8 text file.",
  parameters: WriteFileParameters,
  success: WriteFileSuccess,
  failure: WriteFileFailure,
  failureMode: "return",
});

const ListDirectoryParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  path: Schema.String,
}).pipe(VersionedSchema.make);

const ListDirectorySuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  entries: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      type: Schema.Literals(["file", "directory"]),
    }),
  ),
}).pipe(VersionedSchema.make);

const ListDirectoryFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ListDirectory = ToolExtension.make({
  packageName,
  id: "list_directory",
  description: "List entries in a directory.",
  parameters: ListDirectoryParameters,
  success: ListDirectorySuccess,
  failure: ListDirectoryFailure,
  failureMode: "return",
});

const MakeDirectoryParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
}).pipe(VersionedSchema.make);

const MakeDirectorySuccess = Schema.Struct({ _version: Schema.tag("1.0.0") }).pipe(
  VersionedSchema.make,
);

const MakeDirectoryFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const MakeDirectory = ToolExtension.make({
  packageName,
  id: "make_directory",
  description: "Create a directory.",
  parameters: MakeDirectoryParameters,
  success: MakeDirectorySuccess,
  failure: MakeDirectoryFailure,
  failureMode: "return",
});

const RemoveParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
}).pipe(VersionedSchema.make);

const RemoveSuccess = Schema.Struct({ _version: Schema.tag("1.0.0") }).pipe(VersionedSchema.make);

const RemoveFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const Remove = ToolExtension.make({
  packageName,
  id: "remove",
  description: "Remove a file or directory.",
  parameters: RemoveParameters,
  success: RemoveSuccess,
  failure: RemoveFailure,
  failureMode: "return",
});

const failureOf = (error: FileSystemError) => ({
  _version: "1.0.0" as const,
  message: error.message,
});

export const fileSystemKit = ToolExtensionKit.make(
  ReadFile,
  WriteFile,
  ListDirectory,
  MakeDirectory,
  Remove,
);

const encoder = new TextEncoder();

export const plugin = ToolkitPlugin.make(packageName, "file-system", [FileSystemEnv.FileSystem])(
  fileSystemKit,
  (toolkit) =>
    Effect.succeed(
      toolkit.of({
        read_file: Effect.fn(function* ({ path, encoding }) {
          const fileSystem = yield* FileSystemEnv.FileSystem;

          return yield* fileSystem.read(path).pipe(
            Stream.decodeText({ encoding }),
            Stream.mkString,
            Effect.map((content) => ({
              _version: "1.0.0" as const,
              content,
            })),
            Effect.mapError(failureOf),
          );
        }),
        write_file: Effect.fn(function* ({ path, content }) {
          const fileSystem = yield* FileSystemEnv.FileSystem;

          return yield* fileSystem
            .write(path, encoder.encode(content))
            .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
        }),
        list_directory: Effect.fn(function* ({ path }) {
          const fileSystem = yield* FileSystemEnv.FileSystem;

          return yield* fileSystem.readDirectory(path).pipe(
            Effect.map((entries) => ({
              _version: "1.0.0" as const,
              entries,
            })),
            Effect.mapError(failureOf),
          );
        }),
        make_directory: Effect.fn(function* ({ path, recursive }) {
          const fileSystem = yield* FileSystemEnv.FileSystem;

          return yield* fileSystem
            .makeDirectory(path, { recursive })
            .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
        }),
        remove: Effect.fn(function* ({ path, recursive }) {
          const fileSystem = yield* FileSystemEnv.FileSystem;

          return yield* fileSystem
            .remove(path, { recursive })
            .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
        }),
      }),
    ),
);

export const handlers = plugin.toolkit.toLayer(plugin.handlers(plugin.toolkit));

const mcpToolkit = Toolkit.make(
  plugin.toolkit.tools.read_file.setParameters(
    plugin.toolkit.tools.read_file.parametersSchema.self,
  ),
  plugin.toolkit.tools.write_file.setParameters(
    plugin.toolkit.tools.write_file.parametersSchema.self,
  ),
  plugin.toolkit.tools.list_directory.setParameters(
    plugin.toolkit.tools.list_directory.parametersSchema.self,
  ),
  plugin.toolkit.tools.make_directory.setParameters(
    plugin.toolkit.tools.make_directory.parametersSchema.self,
  ),
  plugin.toolkit.tools.remove.setParameters(plugin.toolkit.tools.remove.parametersSchema.self),
);

export const mcp = McpServer.toolkit(mcpToolkit).pipe(Layer.provide(handlers));
