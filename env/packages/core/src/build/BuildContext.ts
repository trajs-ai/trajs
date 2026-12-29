import { type Brand, Effect, Path, Schema, SchemaGetter } from "effect";

type Source<Path> =
  | Readonly<{ _tag: "Empty" }>
  | Readonly<{ _tag: "Directory"; path: Path; ignore?: ReadonlyArray<string> | undefined }>
  | Readonly<{ _tag: "Tar"; path: Path }>;

export type BuildContext = Source<Brand.Branded<string, "AbsolutePath">>;

export type BuildContextEncoded = Source<string>;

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

const Directory = {
  path: AbsolutePath,
  ignore: Schema.optional(Schema.Array(Schema.String)),
} as const;

export const BuildContext: Schema.TaggedUnion<{
  readonly Empty: Schema.TaggedStruct<"Empty", {}>;
  readonly Directory: Schema.TaggedStruct<"Directory", typeof Directory>;
  readonly Tar: Schema.TaggedStruct<"Tar", { readonly path: typeof AbsolutePath }>;
}> = Schema.TaggedUnion({
  Empty: {},
  Directory,
  Tar: { path: AbsolutePath },
}).annotate({ identifier: "BuildContext" }) satisfies Schema.Codec<
  BuildContext,
  BuildContextEncoded,
  Path.Path
>;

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
