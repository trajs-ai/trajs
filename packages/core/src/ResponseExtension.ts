import { VersionedSchema } from "@trajs/utils";
import { Data, Schema, SchemaTransformation } from "effect";
import { Prompt, Response, Tool } from "effect/ai";

export class ResponseExtensionMetadata extends Schema.Class<
  ResponseExtensionMetadata,
  { readonly brand: unique symbol }
>("ResponseExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

type AnyResponseSchemas = Readonly<{
  text?: VersionedSchema.Any;
  reasoning?: VersionedSchema.Any;
  toolCall?: VersionedSchema.Any;
  toolResult?: VersionedSchema.Any;
  file?: VersionedSchema.Any;
}>;

export type ResponseExtensionKind = keyof AnyResponseSchemas;

export class ResponseExtension<
  const Pkg extends string,
  const Id extends string,
  const Schemas extends AnyResponseSchemas,
> extends Data.TaggedClass("ResponseExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly metadata: ResponseExtensionMetadata;
  readonly response: Schemas;

  constructor({
    packageName,
    id,
    name,
    description,
    response,
  }: Readonly<{
    packageName: Pkg;
    id: Id;
    name?: string;
    description?: string;
    response: Schemas;
  }>) {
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
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly response: Schemas;
}): ResponseExtension<Pkg, Id, Schemas> => new ResponseExtension(options);

type ExtensionSchema<Ext extends Any, Kind extends ResponseExtensionKind> =
  NonNullable<Ext["response"][Kind]> extends VersionedSchema.Any
    ? NonNullable<Ext["response"][Kind]>
    : never;

type SchemasByTag<Exts extends Record<string, Any>, Kind extends ResponseExtensionKind> = {
  readonly [
    K in keyof Exts as [ExtensionSchema<Exts[K], Kind>] extends [never] ? never : Exts[K]["tag"]
  ]: ExtensionSchema<Exts[K], Kind>;
};

type ExtensionFields<Exts extends Record<string, Any>, Kind extends ResponseExtensionKind> = {
  readonly [Tag in keyof SchemasByTag<Exts, Kind>]: Schema.optional<
    Extract<SchemasByTag<Exts, Kind>[Tag], VersionedSchema.Any>
  >;
};

type WithExtensions<
  Part,
  Exts extends Record<string, Any>,
  Kind extends ResponseExtensionKind,
> = Part & {
  readonly extensions?: {
    readonly [Tag in keyof SchemasByTag<Exts, Kind>]?: Schema.Schema.Type<
      SchemasByTag<Exts, Kind>[Tag]
    >;
  };
};

type WithExtensionsEncoded<Part> = Part & {
  readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
};

type WithExtensionsSchema<
  Fields extends Schema.Struct.Fields,
  Ext extends Schema.Constraint,
> = Schema.Struct<Fields & { readonly extensions: Schema.optional<Ext> }>;

const Extensions = <Exts extends Record<string, Any>, Kind extends ResponseExtensionKind>(
  exts: Exts,
  kind: Kind,
): Schema.Struct<ExtensionFields<Exts, Kind>> => {
  const fields: Record<string, Schema.Top> = {};

  for (const extension of Object.values(exts)) {
    const schema = extension.response[kind];

    if (schema !== undefined) fields[extension.tag] = Schema.optional(schema);
  }

  // SAFETY: `fields` maps every extension declaring `kind` to its optional schema.
  return Schema.Struct(fields) as Schema.Struct<ExtensionFields<Exts, Kind>>;
};

const withExtensions = <Fields extends Schema.Struct.Fields, Ext extends Schema.Constraint>(
  fields: Fields,
  extensions: Ext,
  identifier: string,
): WithExtensionsSchema<Fields, Ext> =>
  Schema.Struct({
    ...fields,
    extensions: Schema.optional(extensions),
  }).annotate({ identifier });

const makeUnion = (parts: ReadonlyArray<Schema.Top>): Schema.Top => {
  const [first] = parts;

  if (first === undefined) return Schema.Never;

  if (parts.length === 1) return first;

  return Schema.Union(parts);
};

export type TextParts<Exts extends Record<string, Any>> = WithExtensions<
  Response.TextPart,
  Exts,
  "text"
>;

export type TextPartsEncoded = WithExtensionsEncoded<Response.TextPartEncoded>;

type TextPartsSchema<Exts extends Record<string, Any>> = WithExtensionsSchema<
  typeof Response.TextPart.fields,
  Schema.Struct<ExtensionFields<Exts, "text">>
>;

export const TextParts = <Exts extends Record<string, Any>>(exts: Exts): TextPartsSchema<Exts> =>
  withExtensions(Response.TextPart.fields, Extensions(exts, "text"), "TextParts");

export type ReasoningParts<Exts extends Record<string, Any>> = WithExtensions<
  Response.ReasoningPart,
  Exts,
  "reasoning"
>;

export type ReasoningPartsEncoded = WithExtensionsEncoded<Response.ReasoningPartEncoded>;

type ReasoningPartsSchema<Exts extends Record<string, Any>> = WithExtensionsSchema<
  typeof Response.ReasoningPart.fields,
  Schema.Struct<ExtensionFields<Exts, "reasoning">>
>;

export const ReasoningParts = <Exts extends Record<string, Any>>(
  exts: Exts,
): ReasoningPartsSchema<Exts> =>
  withExtensions(Response.ReasoningPart.fields, Extensions(exts, "reasoning"), "ReasoningParts");

export type ToolCallParts<
  Tools extends Record<string, Tool.Any>,
  Exts extends Record<string, Any>,
  ParametersMode extends Response.ToolParametersMode = "decoded",
> = WithExtensions<Response.ToolCallParts<Tools, ParametersMode>, Exts, "toolCall">;

export type ToolCallPartsEncoded = WithExtensionsEncoded<Response.ToolCallPartEncoded>;

const toolCallParameters = (
  tool: Tool.Any,
  parametersMode: Response.ToolParametersMode,
): Schema.Constraint => {
  switch (parametersMode) {
    case "decoded":
      return tool.parametersSchema;
    case "encoded":
      return Tool.isProviderDefined(tool) && !tool.requiresHandler
        ? Schema.toEncoded(tool.parametersSchema)
        : Schema.Json;
    case "opaque":
    case "deferred":
      return Schema.Unknown;
  }
};

export const ToolCallParts = <
  Tools extends Record<string, Tool.Any>,
  Exts extends Record<string, Any>,
  ParametersMode extends Response.ToolParametersMode = "decoded",
>(
  tools: Tools,
  exts: Exts,
  parametersMode?: ParametersMode,
): Schema.Codec<ToolCallParts<Tools, Exts, ParametersMode>, ToolCallPartsEncoded> => {
  const mode = parametersMode ?? "decoded";
  const extensions = Extensions(exts, "toolCall");

  const parts: Array<Schema.Top> = Object.values(tools).map((tool) =>
    withExtensions(
      Response.ToolCallPart(tool.name, toolCallParameters(tool, mode)).fields,
      extensions,
      "ToolCallParts",
    ),
  );

  if (mode === "deferred") {
    parts.push(
      withExtensions(
        {
          ...Response.ToolCallPart("", Schema.Unknown).fields,
          name: Schema.String,
        },
        extensions,
        "ToolCallParts",
      ),
    );
  }

  const schema = makeUnion(parts);

  // SAFETY: each union member extends `Response.ToolCallPart` with the extension fields.
  return schema as Schema.Codec<ToolCallParts<Tools, Exts, ParametersMode>, ToolCallPartsEncoded>;
};

export type ToolResultParts<
  Tools extends Record<string, Tool.Any>,
  Exts extends Record<string, Any>,
> = WithExtensions<Response.ToolResultParts<Tools>, Exts, "toolResult">;

export type ToolResultPartsEncoded = WithExtensionsEncoded<Response.ToolResultPartEncoded>;

const PartTypeId = "~effect/ai/Response/Part" as const;

const ToolModelOutput = Schema.Array(Prompt.ToolModelOutputPart);

const makeToolResultPart = (
  name: Schema.Top,
  success: Schema.Constraint,
  failure: Schema.Constraint,
  extensions: Schema.Top,
) => {
  const makeSchema = (result: Schema.Constraint, isFailure: boolean) => {
    const encodedResult = Schema.toEncoded(result);

    const common = {
      id: Schema.String,
      type: Schema.Literal("tool-result"),
      isFailure: Schema.Literal(isFailure),
      name,
    };

    const Decoded = Schema.Struct({
      ...common,
      [PartTypeId]: Schema.Literal(PartTypeId),
      result,
      providerExecuted: Schema.Boolean,
      metadata: Response.ProviderMetadata,
      encodedResult,
      modelOutput: Schema.optional(ToolModelOutput),
      preliminary: Schema.Boolean,
      extensions: Schema.optional(extensions),
    });

    const Encoded = Schema.Struct({
      ...common,
      result: encodedResult,
      modelOutput: Schema.optional(Schema.toEncoded(ToolModelOutput)),
      providerExecuted: Schema.optional(Schema.Boolean),
      metadata: Schema.optional(Response.ProviderMetadata),
      preliminary: Schema.optional(Schema.Boolean),
      extensions: Schema.optional(Schema.toEncoded(extensions)),
    });

    return Decoded.pipe(
      Schema.encodeTo(
        Encoded,
        SchemaTransformation.transform({
          decode: (encoded) => ({
            ...encoded,
            [PartTypeId]: PartTypeId,
            providerExecuted: encoded.providerExecuted ?? false,
            metadata: encoded.metadata ?? {},
            encodedResult: encoded.result,
            preliminary: encoded.preliminary ?? false,
          }),
          encode: (decoded) => decoded,
        }),
      ),
    );
  };

  return Schema.Union([makeSchema(success, false), makeSchema(failure, true)]);
};

export const ToolResultParts = <
  Tools extends Record<string, Tool.Any>,
  Exts extends Record<string, Any>,
>(
  tools: Tools,
  exts: Exts,
): Schema.Codec<ToolResultParts<Tools, Exts>, ToolResultPartsEncoded> => {
  const extensions = Extensions(exts, "toolResult");

  const parts: Array<Schema.Top> = Object.values(tools).map((tool) => {
    const failure = Tool.failureResultSchema(tool);

    return Tool.isProviderDefined(tool) && !tool.requiresHandler
      ? makeToolResultPart(Schema.Literal(tool.name), tool.successSchema, failure, extensions)
      : makeToolResultPart(
          Schema.Literal(tool.name),
          Schema.toCodecJson(tool.successSchema),
          Schema.toCodecJson(failure),
          extensions,
        );
  });

  const schema = makeUnion(parts);

  // SAFETY: each union member extends `Response.ToolResultPart` with the extension fields.
  return schema as Schema.Codec<ToolResultParts<Tools, Exts>, ToolResultPartsEncoded>;
};

export type FileParts<Exts extends Record<string, Any>> = WithExtensions<
  Response.FilePart,
  Exts,
  "file"
>;

export type FilePartsEncoded = WithExtensionsEncoded<Response.FilePartEncoded>;

type FilePartsSchema<Exts extends Record<string, Any>> = WithExtensionsSchema<
  typeof Response.FilePart.fields,
  Schema.Struct<ExtensionFields<Exts, "file">>
>;

export const FileParts = <Exts extends Record<string, Any>>(exts: Exts): FilePartsSchema<Exts> =>
  withExtensions(Response.FilePart.fields, Extensions(exts, "file"), "FileParts");
