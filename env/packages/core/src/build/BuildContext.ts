import { Effect, Path, Schema, SchemaGetter } from "effect";

const AbsolutePath = Schema.String.pipe(
  Schema.decode({
    decode: SchemaGetter.checkEffect((path) =>
      Path.Path.pipe(Effect.map((paths) => paths.isAbsolute(path) || "Expected an absolute path")),
    ),
    encode: SchemaGetter.passthrough(),
  }),
  Schema.brand("AbsolutePath"),
);

const absolutePath = Schema.decodeEffect(AbsolutePath);

export const BuildContext = Schema.TaggedUnion({
  Empty: {},
  Directory: {
    path: AbsolutePath,
    ignore: Schema.optional(Schema.Array(Schema.String)),
  },
  Tar: { path: AbsolutePath },
}).annotate({ identifier: "BuildContext" });

export type BuildContext = typeof BuildContext.Type;

export type BuildContextEncoded = typeof BuildContext.Encoded;

export const empty = BuildContext.cases.Empty.make({});

export const directory = (
  path: string,
  options: { readonly ignore?: ReadonlyArray<string> | undefined } = {},
) =>
  absolutePath(path).pipe(
    Effect.map((path) => BuildContext.cases.Directory.make({ ...options, path })),
  );

export const tar = (path: string) =>
  absolutePath(path).pipe(Effect.map((path) => BuildContext.cases.Tar.make({ path })));
