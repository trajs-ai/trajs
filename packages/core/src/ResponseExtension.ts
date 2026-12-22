import type { VersionedSchema } from "@trajs/utils";
import { Data, Effect, Schema, SchemaParser } from "effect";
import { Response, Tool, Toolkit } from "effect/ai";

export class ResponseExtensionMetadata extends Schema.Class<
  ResponseExtensionMetadata,
  { readonly brand: unique symbol }
>("ResponseExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type ResponseExtensionKind = "text" | "reasoning" | "toolCall" | "toolResult" | "file";

type AnyResponseSchemas = Readonly<Partial<Record<ResponseExtensionKind, VersionedSchema.Any>>>;

type Options<Pkg extends string, Id extends string, Schemas extends AnyResponseSchemas> = Readonly<{
  packageName: Pkg;
  id: Id;
  name?: string;
  description?: string;
  response: Schemas;
}>;

export class ResponseExtension<
  const Pkg extends string,
  const Id extends string,
  const Schemas extends AnyResponseSchemas,
> extends Data.TaggedClass("ResponseExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly metadata: ResponseExtensionMetadata;
  readonly response: Schemas;

  constructor({ packageName, id, name, description, response }: Options<Pkg, Id, Schemas>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.metadata = new ResponseExtensionMetadata({ name, description });
    this.response = response;
  }
}

export type Any = ResponseExtension<string, string, AnyResponseSchemas>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  const Schemas extends AnyResponseSchemas,
>(
  options: Options<Pkg, Id, Schemas>,
): ResponseExtension<Pkg, Id, Schemas> => new ResponseExtension(options);

type AnyExtensions = Record<string, Any>;

type AnyTools = Record<string, Tool.Any>;

type ExtensionFields<Exts extends AnyExtensions, Kind extends ResponseExtensionKind> = {
  readonly [
    Ext in Exts[keyof Exts] as Kind extends keyof Ext["response"] ? Ext["tag"] : never
  ]: Schema.optional<NonNullable<Ext["response"][Kind]>>;
};

type WithExtensions<Part, Exts extends AnyExtensions, Kind extends ResponseExtensionKind> = Part & {
  readonly extensions?: Schema.Struct.Type<ExtensionFields<Exts, Kind>>;
};

type WithExtensionsEncoded<Part> = Part & {
  readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
};

const extensionField = <Exts extends AnyExtensions, Kind extends ResponseExtensionKind>(
  exts: Exts,
  kind: Kind,
) => {
  const fields: Record<string, Schema.Top> = {};

  for (const { tag, response } of Object.values(exts)) {
    const schema = response[kind];

    if (schema !== undefined) fields[tag] = Schema.optional(schema);
  }

  // SAFETY: only extensions declaring `kind` contribute an optional field under their tag.
  return Schema.optional(Schema.Struct(fields as ExtensionFields<Exts, Kind>));
};

const withExtensions =
  <Fields extends Schema.Struct.Fields, Kind extends ResponseExtensionKind>(
    part: Schema.Struct<Fields>,
    kind: Kind,
    identifier: string,
  ) =>
  <Exts extends AnyExtensions>(exts: Exts) =>
    Schema.Struct({ ...part.fields, extensions: extensionField(exts, kind) }).annotate({
      identifier,
    });

export type TextParts<Exts extends AnyExtensions> = WithExtensions<Response.TextPart, Exts, "text">;

export type TextPartsEncoded = WithExtensionsEncoded<Response.TextPartEncoded>;

export const TextParts = withExtensions(Response.TextPart, "text", "TextParts");

export type ReasoningParts<Exts extends AnyExtensions> = WithExtensions<
  Response.ReasoningPart,
  Exts,
  "reasoning"
>;

export type ReasoningPartsEncoded = WithExtensionsEncoded<Response.ReasoningPartEncoded>;

export const ReasoningParts = withExtensions(Response.ReasoningPart, "reasoning", "ReasoningParts");

export type FileParts<Exts extends AnyExtensions> = WithExtensions<Response.FilePart, Exts, "file">;

export type FilePartsEncoded = WithExtensionsEncoded<Response.FilePartEncoded>;

export const FileParts = withExtensions(Response.FilePart, "file", "FileParts");

export type ToolCallParts<
  Tools extends AnyTools,
  Exts extends AnyExtensions,
  ParametersMode extends Response.ToolParametersMode = "decoded",
> = WithExtensions<Response.ToolCallParts<Tools, ParametersMode>, Exts, "toolCall">;

export type ToolCallPartsEncoded = WithExtensionsEncoded<Response.ToolCallPartEncoded>;

export const ToolCallParts = <
  Tools extends AnyTools,
  Exts extends AnyExtensions,
  ParametersMode extends Response.ToolParametersMode = "decoded",
>(
  tools: Tools,
  exts: Exts,
  parametersMode?: ParametersMode,
) => {
  const extensions = extensionField(exts, "toolCall");
  const base = Response.ToolCallPart("", Schema.Unknown);

  const parts: Array<Schema.Top> =
    parametersMode === "deferred"
      ? [Schema.Struct({ ...base.fields, name: Schema.String, extensions })]
      : Object.values(tools).map((tool) => {
          let params: Schema.Constraint = tool.parametersSchema;

          if (parametersMode === "opaque") params = Schema.Unknown;

          if (parametersMode === "encoded") {
            params =
              Tool.isProviderDefined(tool) && !tool.requiresHandler
                ? Schema.toEncoded(tool.parametersSchema)
                : Schema.Json;
          }

          return Schema.Struct({
            ...base.fields,
            name: Schema.Literal(tool.name),
            params,
            extensions,
          });
        });

  // SAFETY: each declared name selects its parameters, while deferred calls accept any name.
  return Schema.Union(parts).annotate({ identifier: "ToolCallParts" }) as Schema.Codec<
    ToolCallParts<Tools, Exts, ParametersMode>,
    ToolCallPartsEncoded,
    unknown,
    unknown
  >;
};

export type ToolResultParts<Tools extends AnyTools, Exts extends AnyExtensions> = WithExtensions<
  Response.ToolResultParts<Tools>,
  Exts,
  "toolResult"
>;

export type ToolResultPartsEncoded = WithExtensionsEncoded<Response.ToolResultPartEncoded>;

export const ToolResultParts = <Tools extends AnyTools, Exts extends AnyExtensions>(
  tools: Tools,
  exts: Exts,
): Schema.Codec<ToolResultParts<Tools, Exts>, ToolResultPartsEncoded, unknown, unknown> => {
  const toolkit = Toolkit.make(...Object.values(tools));

  const fields = Schema.Struct({
    type: Schema.Literal("tool-result"),
    extensions: extensionField(exts, "toolResult"),
  });

  // Tool results transform the whole object. Let Effect reverse both codecs when encoding.
  return Schema.declareConstructor<ToolResultParts<Tools, Exts>, ToolResultPartsEncoded>()(
    [fields, Response.Part(toolkit)],
    ([fields, part]) => {
      const parseFields = SchemaParser.decodeUnknownEffect(fields);
      const parsePart = SchemaParser.decodeUnknownEffect(part);

      return (input) =>
        Effect.zipWith(parseFields(input), parsePart(input), (extra, result) => {
          // SAFETY: `fields` restricts the toolkit's response union to tool results.
          return { ...result, ...extra } as ToolResultParts<Tools, Exts>;
        });
    },
  );
};
