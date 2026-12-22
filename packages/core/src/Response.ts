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

type ResponseKind = "text" | "reasoning" | "toolCall" | "toolResult" | "file" | "source";

type ExtensionSchema<
  Extension extends ResponseExtension.Any,
  Kind extends ResponseKind,
> = Kind extends keyof Extension["response"]
  ? Extract<NonNullable<Extension["response"][Kind]>, VersionedSchema.Any>
  : never;

type TypeExtensions<Kit extends ResponseExtensionKit.Any, Kind extends ResponseKind> = {
  readonly [
    Extension in Kit["exts"][number] as ExtensionSchema<Extension, Kind> extends never
      ? never
      : Extension["tag"]
  ]?: Schema.Schema.Type<ExtensionSchema<Extension, Kind>>;
};

type EncodedExtensions<Kit extends ResponseExtensionKit.Any, Kind extends ResponseKind> = {
  readonly [
    Extension in Kit["exts"][number] as ExtensionSchema<Extension, Kind> extends never
      ? never
      : Extension["tag"]
  ]?: Schema.Codec.Encoded<ExtensionSchema<Extension, Kind>>;
};

type TypeExtensionField<Kit extends ResponseExtensionKit.Any, Kind extends ResponseKind> = {
  readonly extensions?: TypeExtensions<Kit, Kind>;
};

type EncodedExtensionField<Kit extends ResponseExtensionKit.Any, Kind extends ResponseKind> = {
  readonly extensions?: EncodedExtensions<Kit, Kind>;
};

type AddExtensions<
  Parts extends { readonly type: string },
  Extensions extends { readonly extensions?: unknown },
> = Parts extends { readonly type: string } ? Parts & Extensions : never;

type TextResponsePart<Kit extends ResponseExtensionKit.Any> = AiResponse.TextPart &
  TypeExtensionField<Kit, "text">;

type ReasoningResponsePart<Kit extends ResponseExtensionKit.Any> = AiResponse.ReasoningPart &
  TypeExtensionField<Kit, "reasoning">;

type ToolCallResponsePart<
  ToolkitConfig extends Toolkit.Any,
  Kit extends ResponseExtensionKit.Any,
> =
  | AddExtensions<
      AiResponse.ToolCallParts<Toolkit.Tools<ToolkitConfig>>,
      TypeExtensionField<Kit, "toolCall">
    >
  | AddExtensions<AiResponse.ToolCallPart<string, unknown>, TypeExtensionField<Kit, "toolCall">>;

type ToolResultResponsePart<
  ToolkitConfig extends Toolkit.Any,
  Kit extends ResponseExtensionKit.Any,
> =
  | AddExtensions<
      AiResponse.ToolResultParts<Toolkit.Tools<ToolkitConfig>>,
      TypeExtensionField<Kit, "toolResult">
    >
  | AddExtensions<
      AiResponse.ToolResultPart<string, unknown, unknown>,
      TypeExtensionField<Kit, "toolResult">
    >;

type FileResponsePart<Kit extends ResponseExtensionKit.Any> = AiResponse.FilePart &
  TypeExtensionField<Kit, "file">;

type SourceResponsePart<Kit extends ResponseExtensionKit.Any> =
  | (AiResponse.DocumentSourcePart & TypeExtensionField<Kit, "source">)
  | (AiResponse.UrlSourcePart & TypeExtensionField<Kit, "source">);

type TextResponsePartEncoded<Kit extends ResponseExtensionKit.Any> = AiResponse.TextPartEncoded &
  EncodedExtensionField<Kit, "text">;

type ReasoningResponsePartEncoded<Kit extends ResponseExtensionKit.Any> =
  AiResponse.ReasoningPartEncoded & EncodedExtensionField<Kit, "reasoning">;

type ToolCallResponsePartEncoded<Kit extends ResponseExtensionKit.Any> =
  AiResponse.ToolCallPartEncoded & EncodedExtensionField<Kit, "toolCall">;

type ToolResultResponsePartEncoded<Kit extends ResponseExtensionKit.Any> =
  AiResponse.ToolResultPartEncoded & EncodedExtensionField<Kit, "toolResult">;

type FileResponsePartEncoded<Kit extends ResponseExtensionKit.Any> = AiResponse.FilePartEncoded &
  EncodedExtensionField<Kit, "file">;

type SourceResponsePartEncoded<Kit extends ResponseExtensionKit.Any> =
  | (AiResponse.DocumentSourcePartEncoded & EncodedExtensionField<Kit, "source">)
  | (AiResponse.UrlSourcePartEncoded & EncodedExtensionField<Kit, "source">);

type ResponsePart<
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any,
> =
  | TextResponsePart<ExtensionKit>
  | ReasoningResponsePart<ExtensionKit>
  | ToolCallResponsePart<ToolkitConfig, ExtensionKit>
  | ToolResultResponsePart<ToolkitConfig, ExtensionKit>
  | AiResponse.ToolApprovalRequestPart
  | FileResponsePart<ExtensionKit>
  | SourceResponsePart<ExtensionKit>
  | AiResponse.ResponseMetadataPart
  | AiResponse.FinishPart;

type ResponsePartEncoded<ExtensionKit extends ResponseExtensionKit.Any> =
  | TextResponsePartEncoded<ExtensionKit>
  | ReasoningResponsePartEncoded<ExtensionKit>
  | ToolCallResponsePartEncoded<ExtensionKit>
  | ToolResultResponsePartEncoded<ExtensionKit>
  | AiResponse.ToolApprovalRequestPartEncoded
  | FileResponsePartEncoded<ExtensionKit>
  | SourceResponsePartEncoded<ExtensionKit>
  | AiResponse.ResponseMetadataPartEncoded
  | AiResponse.FinishPartEncoded;

type ToolkitPart<ToolkitConfig extends Toolkit.Any> = ReturnType<typeof Part<ToolkitConfig>>;

type DecodingServices<
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any,
> =
  | ToolkitPart<ToolkitConfig>["DecodingServices"]
  | ResponseExtensionKit.DecodingServices<ExtensionKit>;

type EncodingServices<
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any,
> =
  | ToolkitPart<ToolkitConfig>["EncodingServices"]
  | ResponseExtensionKit.EncodingServices<ExtensionKit>;

const PartTypeId = "~effect/ai/Response/Part" as const;

const BasePart = Schema.Struct({
  [PartTypeId]: Schema.tag(PartTypeId).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(PartTypeId), { encodingStrategy: "omit" }),
  ),
  metadata: ProviderMetadata.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});

const ModelOutput = Schema.Array(Prompt.ToolModelOutputPart);

type PartExtensions = Readonly<Record<ResponseKind, Schema.Top>>;

const extensionSchemas = (kit: ResponseExtensionKit.Any): PartExtensions => {
  const schemaFor = (kind: ResponseKind) => {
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

const withExtensions = <StructSchema extends Schema.Struct<Schema.Struct.Fields>>(
  schema: StructSchema,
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

const anyToolPartSchemas = (extensions: PartExtensions): ReadonlyArray<Schema.Top> => [
  makeToolCallPart(Schema.String, Schema.Unknown, extensions.toolCall),
  makeToolResultPart(Schema.String, Schema.Unknown, Schema.Unknown, extensions.toolResult),
];

const toolPartSchemas = (
  toolkit: Toolkit.Any,
  extensions: PartExtensions,
): ReadonlyArray<Schema.Top> => [
  ...Object.values(toolkit.tools).flatMap((tool) => {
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
  }),
  ...anyToolPartSchemas(extensions),
];

const partSchemas = (
  toolkit: Toolkit.Any,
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
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
>({
  toolkit,
  extensions,
}: {
  toolkit: ToolkitConfig;
  extensions?: ExtensionKit;
}) => {
  const responseExtensions = extensions ?? ResponseExtensionKit.empty;
  const parts = extensionSchemas(responseExtensions);

  const schema: Schema.Top = Schema.Union(partSchemas(toolkit, parts));

  // SAFETY: every part schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    ResponsePart<ToolkitConfig, ExtensionKit>,
    ResponsePartEncoded<ExtensionKit>,
    DecodingServices<ToolkitConfig, ExtensionKit>,
    EncodingServices<ToolkitConfig, ExtensionKit>
  >;
};

export type Response<
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
> = Schema.Schema.Type<ReturnType<typeof Response<ToolkitConfig, ExtensionKit>>>;

export type ResponseEncoded<
  ToolkitConfig extends Toolkit.Any,
  ExtensionKit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
> = Schema.Codec.Encoded<typeof Response<ToolkitConfig, ExtensionKit>>;
