import { ToolExtension, ToolExtensionKit, Toolkit } from "@trajs/core";
import { type FileSystemError, FileSystemEnv } from "@trajs/env";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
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

export const plugin = ToolPlugin.make(packageName, "file-system", fileSystemKit, {
  dependencies: [FileSystemEnv.FileSystem],
});

const buildHandlers = (toolkit: typeof plugin.toolkit) =>
  Effect.succeed(
    toolkit.of({
      "@trajs/harness-toolkit/file-system/read_file": Effect.fn(function* ({ path, encoding }) {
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
      "@trajs/harness-toolkit/file-system/write_file": Effect.fn(function* ({ path, content }) {
        const fileSystem = yield* FileSystemEnv.FileSystem;

        return yield* fileSystem
          .write(path, encoder.encode(content))
          .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
      }),
      "@trajs/harness-toolkit/file-system/list_directory": Effect.fn(function* ({ path }) {
        const fileSystem = yield* FileSystemEnv.FileSystem;

        return yield* fileSystem.readDirectory(path).pipe(
          Effect.map((entries) => ({
            _version: "1.0.0" as const,
            entries,
          })),
          Effect.mapError(failureOf),
        );
      }),
      "@trajs/harness-toolkit/file-system/make_directory": Effect.fn(function* ({
        path,
        recursive,
      }) {
        const fileSystem = yield* FileSystemEnv.FileSystem;

        return yield* fileSystem
          .makeDirectory(path, { recursive })
          .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
      }),
      "@trajs/harness-toolkit/file-system/remove": Effect.fn(function* ({ path, recursive }) {
        const fileSystem = yield* FileSystemEnv.FileSystem;

        return yield* fileSystem
          .remove(path, { recursive })
          .pipe(Effect.as({ _version: "1.0.0" as const }), Effect.mapError(failureOf));
      }),
    }),
  );

export const handlers = plugin.toLayer(buildHandlers);

const toolHandlers = plugin.toolkit.toLayer(buildHandlers(plugin.toolkit));

const readFile = plugin.toolkit.tools["@trajs/harness-toolkit/file-system/read_file"];
const writeFile = plugin.toolkit.tools["@trajs/harness-toolkit/file-system/write_file"];
const listDirectory = plugin.toolkit.tools["@trajs/harness-toolkit/file-system/list_directory"];
const makeDirectory = plugin.toolkit.tools["@trajs/harness-toolkit/file-system/make_directory"];
const remove = plugin.toolkit.tools["@trajs/harness-toolkit/file-system/remove"];

const mcpToolkit = Toolkit.make(
  readFile.setParameters(readFile.parametersSchema.self),
  writeFile.setParameters(writeFile.parametersSchema.self),
  listDirectory.setParameters(listDirectory.parametersSchema.self),
  makeDirectory.setParameters(makeDirectory.parametersSchema.self),
  remove.setParameters(remove.parametersSchema.self),
);

export const mcp = McpServer.toolkit(mcpToolkit).pipe(Layer.provide(toolHandlers));
