import type { VersionedSchema } from "@trajs/utils";
import { Effect, Schema, SchemaTransformation } from "effect";
import type * as AiResponse from "effect/ai/Response";
import {
  DocumentSourcePart,
  FilePart,
  FinishPart,
  Part,
  ProviderMetadata,
  ReasoningPart,
  ResponseMetadataPart,
  TextPart,
  ToolApprovalRequestPart,
  UrlSourcePart,
} from "effect/ai/Response";
import { identity } from "effect/Function";

import * as Prompt from "#/Prompt.ts";
import type * as ResponseExtension from "#/ResponseExtension.ts";
import * as ResponseExtensionKit from "#/ResponseExtensionKit.ts";
import * as Tool from "#/Tool.ts";
import type * as Toolkit from "#/Toolkit.ts";

export * from "effect/ai/Response";

type Kind = "text" | "reasoning" | "toolCall" | "toolResult" | "file" | "source";

type Mode = "Type" | "Encoded";

type SchemaOf<
  Ext extends ResponseExtension.Any,
  Key extends Kind,
> = Key extends keyof Ext["response"]
  ? NonNullable<Ext["response"][Key]> extends infer Schema extends VersionedSchema.Any
    ? Schema
    : never
  : never;

type ExtensionsOf<Kit extends ResponseExtensionKit.Any, Key extends Kind, M extends Mode> = {
  readonly [
    Ext in Kit["exts"][number] as SchemaOf<Ext, Key> extends never ? never : Ext["tag"]
  ]?: M extends "Type"
    ? Schema.Schema.Type<SchemaOf<Ext, Key>>
    : Schema.Codec.Encoded<SchemaOf<Ext, Key>>;
};

type WithExtensions<
  Part_,
  Kit extends ResponseExtensionKit.Any,
  Key extends Kind,
  M extends Mode,
> = Part_ extends unknown
  ? Part_ & {
      readonly extensions?: ExtensionsOf<Kit, Key, M>;
    }
  : never;

type ResponsePart<Toolkit_ extends Toolkit.Any, Kit extends ResponseExtensionKit.Any> =
  | WithExtensions<AiResponse.TextPart, Kit, "text", "Type">
  | WithExtensions<AiResponse.ReasoningPart, Kit, "reasoning", "Type">
  | WithExtensions<
      AiResponse.ToolCallParts<Toolkit.Tools<Toolkit_>> | AiResponse.ToolCallPart<string, unknown>,
      Kit,
      "toolCall",
      "Type"
    >
  | WithExtensions<
      | AiResponse.ToolResultParts<Toolkit.Tools<Toolkit_>>
      | AiResponse.ToolResultPart<string, unknown, unknown>,
      Kit,
      "toolResult",
      "Type"
    >
  | AiResponse.ToolApprovalRequestPart
  | WithExtensions<AiResponse.FilePart, Kit, "file", "Type">
  | WithExtensions<AiResponse.DocumentSourcePart | AiResponse.UrlSourcePart, Kit, "source", "Type">
  | AiResponse.ResponseMetadataPart
  | AiResponse.FinishPart;

type ResponsePartEncoded<Kit extends ResponseExtensionKit.Any> =
  | WithExtensions<AiResponse.TextPartEncoded, Kit, "text", "Encoded">
  | WithExtensions<AiResponse.ReasoningPartEncoded, Kit, "reasoning", "Encoded">
  | WithExtensions<AiResponse.ToolCallPartEncoded, Kit, "toolCall", "Encoded">
  | WithExtensions<AiResponse.ToolResultPartEncoded, Kit, "toolResult", "Encoded">
  | AiResponse.ToolApprovalRequestPartEncoded
  | WithExtensions<AiResponse.FilePartEncoded, Kit, "file", "Encoded">
  | WithExtensions<
      AiResponse.DocumentSourcePartEncoded | AiResponse.UrlSourcePartEncoded,
      Kit,
      "source",
      "Encoded"
    >
  | AiResponse.ResponseMetadataPartEncoded
  | AiResponse.FinishPartEncoded;

type ExtensionServices<
  Kit extends ResponseExtensionKit.Any,
  Services extends "DecodingServices" | "EncodingServices",
> = {
  [Ext in Kit["exts"][number] as Ext["tag"]]: {
    [Key in Kind]: SchemaOf<Ext, Key> extends infer Schema extends VersionedSchema.Any
      ? Schema[Services]
      : never;
  }[Kind];
}[Kit["exts"][number]["tag"]];

type BasePart<Kit extends Toolkit.Any> = ReturnType<typeof Part<Kit>>;

type DecodingServices<Toolkit_ extends Toolkit.Any, Kit extends ResponseExtensionKit.Any> =
  | BasePart<Toolkit_>["DecodingServices"]
  | ExtensionServices<Kit, "DecodingServices">;

type EncodingServices<Toolkit_ extends Toolkit.Any, Kit extends ResponseExtensionKit.Any> =
  | BasePart<Toolkit_>["EncodingServices"]
  | ExtensionServices<Kit, "EncodingServices">;

const PartTypeId = "~effect/ai/Response/Part" as const;

const BasePart = Schema.Struct({
  [PartTypeId]: Schema.tag(PartTypeId).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(PartTypeId), { encodingStrategy: "omit" }),
  ),
  metadata: ProviderMetadata.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});

const ModelOutput = Schema.Array(Prompt.ToolModelOutputPart);

type PartExtensions = Readonly<Record<Kind, Schema.Top>>;

const extensionSchemas = (kit: ResponseExtensionKit.Any): PartExtensions => {
  const schemaFor = (kind: Kind) => {
    const fields: Record<string, Schema.Top> = {};

    for (const extension of kit.exts) {
      const schema = extension.response[kind];

      if (schema !== undefined) fields[extension.tag] = Schema.optional(schema);
    }

    return Schema.Struct(fields);
  };

  return {
    text: schemaFor("text"),
    reasoning: schemaFor("reasoning"),
    toolCall: schemaFor("toolCall"),
    toolResult: schemaFor("toolResult"),
    file: schemaFor("file"),
    source: schemaFor("source"),
  };
};

const withExtensions = <Schema_ extends Schema.Struct<Schema.Struct.Fields>>(
  schema: Schema_,
  extensions: Schema.Top,
) => schema.pipe(Schema.fieldsAssign({ extensions: Schema.optional(extensions) }));

const makeToolCallPart = (name: Schema.Top, params: Schema.Constraint, extensions: Schema.Top) =>
  Schema.Struct({
    ...BasePart.fields,
    type: Schema.Literal("tool-call"),
    id: Schema.String,
    name,
    params,
    providerExecuted: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
    extensions: Schema.optional(extensions),
  }).annotate({ identifier: "ToolCallPart" });

const makeToolResultPart = (
  name: Schema.Top,
  success: Schema.Constraint,
  failure: Schema.Constraint,
  extensions: Schema.Top,
): Schema.Top => {
  const makeSchema = (result: Schema.Constraint, isFailure: boolean): Schema.Top => {
    const encodedResult = Schema.toEncoded(result);

    const Common = {
      id: Schema.String,
      type: Schema.Literal("tool-result"),
      isFailure: Schema.Literal(isFailure),
      name,
    };

    const Decoded = Schema.Struct({
      ...Common,
      [PartTypeId]: Schema.Literal(PartTypeId),
      result,
      providerExecuted: Schema.Boolean,
      metadata: ProviderMetadata,
      encodedResult,
      modelOutput: Schema.optional(ModelOutput),
      preliminary: Schema.Boolean,
      extensions: Schema.optional(extensions),
    });

    const Encoded = Schema.Struct({
      ...Common,
      result: encodedResult,
      modelOutput: Schema.optional(Schema.toEncoded(ModelOutput)),
      providerExecuted: Schema.optional(Schema.Boolean),
      metadata: Schema.optional(ProviderMetadata),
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
          encode: identity,
        }),
      ),
    );
  };

  return Schema.Union([makeSchema(success, false), makeSchema(failure, true)]);
};

const toolPartSchemas = (toolkit: Toolkit.Any | undefined, extensions: PartExtensions) => {
  if (toolkit === undefined) {
    return [
      makeToolCallPart(Schema.String, Schema.Unknown, extensions.toolCall),
      makeToolResultPart(Schema.String, Schema.Unknown, Schema.Unknown, extensions.toolResult),
    ];
  }

  return Object.values(toolkit.tools).flatMap((tool) => {
    const hasProviderResults = Tool.isProviderDefined(tool) && !tool.requiresHandler;

    const success = hasProviderResults
      ? tool.successSchema
      : Schema.toCodecJson(tool.successSchema);

    const failure = Tool.failureResultSchema(tool);
    const failureResult = hasProviderResults ? failure : Schema.toCodecJson(failure);

    return [
      makeToolCallPart(Schema.Literal(tool.name), tool.parametersSchema, extensions.toolCall),
      makeToolResultPart(Schema.Literal(tool.name), success, failureResult, extensions.toolResult),
    ];
  });
};

const partSchemas = (
  toolkit: Toolkit.Any | undefined,
  extensions: PartExtensions,
): ReadonlyArray<Schema.Top> => [
  withExtensions(TextPart, extensions.text),
  withExtensions(ReasoningPart, extensions.reasoning),
  ToolApprovalRequestPart,
  withExtensions(FilePart, extensions.file),
  withExtensions(DocumentSourcePart, extensions.source),
  withExtensions(UrlSourcePart, extensions.source),
  ResponseMetadataPart,
  FinishPart,
  ...toolPartSchemas(toolkit, extensions),
];

export const Response = <
  Kit extends Toolkit.Any,
  Extkit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
>({
  toolkit,
  extensions,
}: {
  toolkit: Kit;
  extensions?: Extkit;
}) => {
  const kit = extensions ?? ResponseExtensionKit.empty;
  const parts = extensionSchemas(kit);

  const schema: Schema.Top = Schema.Union([
    ...partSchemas(toolkit, parts),
    ...toolPartSchemas(undefined, parts),
  ]);

  // SAFETY: every part schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    ResponsePart<Kit, Extkit>,
    ResponsePartEncoded<Extkit>,
    DecodingServices<Kit, Extkit>,
    EncodingServices<Kit, Extkit>
  >;
};

export type Response<
  Kit extends Toolkit.Any,
  Extkit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
> = Schema.Schema.Type<ReturnType<typeof Response<Kit, Extkit>>>;

export type ResponseEncoded<
  Kit extends Toolkit.Any,
  Extkit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
> = Schema.Codec.Encoded<typeof Response<Kit, Extkit>>;
