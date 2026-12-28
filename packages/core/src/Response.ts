import type { VersionedSchema } from "@trajs/utils";
import { Schema, SchemaTransformation } from "effect";
import { Prompt } from "effect/ai";
import {
  DocumentSourcePart as BaseDocumentSourcePart,
  FilePart as BaseFilePart,
  FinishPart as BaseFinishPart,
  ProviderMetadata as BaseProviderMetadata,
  ReasoningDeltaPart as BaseReasoningDeltaPart,
  ReasoningEndPart as BaseReasoningEndPart,
  ReasoningPart as BaseReasoningPart,
  ReasoningStartPart as BaseReasoningStartPart,
  ResponseMetadataPart as BaseResponseMetadataPart,
  TextDeltaPart as BaseTextDeltaPart,
  TextEndPart as BaseTextEndPart,
  TextPart as BaseTextPart,
  TextStartPart as BaseTextStartPart,
  ToolApprovalRequestPart as BaseToolApprovalRequestPart,
  ToolCallPart as BaseToolCallPart,
  ToolParamsDeltaPart as BaseToolParamsDeltaPart,
  ToolParamsEndPart as BaseToolParamsEndPart,
  ToolParamsStartPart as BaseToolParamsStartPart,
  UrlSourcePart as BaseUrlSourcePart,
} from "effect/ai/Response";
import type {
  DocumentSourcePartEncoded as BaseDocumentSourcePartEncoded,
  FilePartEncoded as BaseFilePartEncoded,
  FinishPartEncoded as BaseFinishPartEncoded,
  ReasoningDeltaPartEncoded as BaseReasoningDeltaPartEncoded,
  ReasoningEndPartEncoded as BaseReasoningEndPartEncoded,
  ReasoningPartEncoded as BaseReasoningPartEncoded,
  ReasoningStartPartEncoded as BaseReasoningStartPartEncoded,
  ResponseMetadataPartEncoded as BaseResponseMetadataPartEncoded,
  TextDeltaPartEncoded as BaseTextDeltaPartEncoded,
  TextEndPartEncoded as BaseTextEndPartEncoded,
  TextPartEncoded as BaseTextPartEncoded,
  TextStartPartEncoded as BaseTextStartPartEncoded,
  ToolApprovalRequestPartEncoded as BaseToolApprovalRequestPartEncoded,
  ToolCallPartEncoded as BaseToolCallPartEncoded,
  ToolCallParts as BaseToolCallParts,
  ToolParamsDeltaPartEncoded as BaseToolParamsDeltaPartEncoded,
  ToolParamsEndPartEncoded as BaseToolParamsEndPartEncoded,
  ToolParamsStartPartEncoded as BaseToolParamsStartPartEncoded,
  ToolParametersMode as BaseToolParametersMode,
  ToolResultPartEncoded as BaseToolResultPartEncoded,
  ToolResultParts as BaseToolResultParts,
  UrlSourcePartEncoded as BaseUrlSourcePartEncoded,
} from "effect/ai/Response";

import { type ResponseTools, toResponseTool } from "#/internal/tool-extension.ts";
import type { Any, ResponseExtensionKind } from "#/ResponseExtension.ts";
import * as Tool from "#/Tool.ts";
import type * as ToolExtension from "#/ToolExtension.ts";

type WithExtensions<
  Part,
  RespExts extends Record<string, Any>,
  Kind extends ResponseExtensionKind,
> = Readonly<
  Part & {
    readonly extensions?: Schema.Struct.Type<ExtensionFields<RespExts, Kind>>;
  }
>;

type WithExtensionsEncoded<Part> = Readonly<
  Part & {
    readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
  }
>;

type ExtensionFields<RespExts extends Record<string, Any>, Kind extends ResponseExtensionKind> = {
  readonly [
    Ext in RespExts[keyof RespExts] as Kind extends keyof Ext["response"] ? Ext["tag"] : never
  ]: Schema.optional<NonNullable<Ext["response"][Kind]>>;
};

const extensionFields = <RespExts extends Record<string, Any>, Kind extends ResponseExtensionKind>(
  respExts: RespExts,
  kind: Kind,
): ExtensionFields<RespExts, Kind> => {
  const fields = Object.values(respExts).flatMap((ext) => {
    const schema = ext.response[kind];

    return schema === undefined ? [] : [[ext.tag, Schema.optional(schema)]];
  });

  // SAFETY: `fields` contains the optional schema for every extension that supports `kind`.
  return Object.fromEntries(fields) as ExtensionFields<RespExts, Kind>;
};

type ExtensionSchema<
  RespExts extends Record<string, Any>,
  Kind extends ResponseExtensionKind,
> = Schema.Codec<
  Schema.Struct.Type<ExtensionFields<RespExts, Kind>>,
  Readonly<Record<string, VersionedSchema.Any["Encoded"]>>,
  Schema.Struct.DecodingServices<ExtensionFields<RespExts, Kind>>,
  Schema.Struct.EncodingServices<ExtensionFields<RespExts, Kind>>
>;

const extensionSchema = <RespExts extends Record<string, Any>, Kind extends ResponseExtensionKind>(
  respExts: RespExts,
  kind: Kind,
): ExtensionSchema<RespExts, Kind> =>
  // SAFETY: encoding widens the extension fields to the shared encoded record.
  Schema.Struct(extensionFields(respExts, kind)) as ExtensionSchema<RespExts, Kind>;

export type TextPart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseTextPart,
  RespExts,
  "text"
>;

export type TextPartEncoded = WithExtensionsEncoded<BaseTextPartEncoded>;

export const TextPart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseTextPart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "text">>;
  }
> =>
  BaseTextPart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "text").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "TextPart",
  }) satisfies Schema.Codec<
    TextPart<RespExts>,
    TextPartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "text">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "text">>
  >;

export type TextEndPart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseTextEndPart,
  RespExts,
  "text"
>;

export type TextEndPartEncoded = WithExtensionsEncoded<BaseTextEndPartEncoded>;

export const TextEndPart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseTextEndPart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "text">>;
  }
> =>
  BaseTextEndPart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "text").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "TextEndPart",
  }) satisfies Schema.Codec<
    TextEndPart<RespExts>,
    TextEndPartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "text">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "text">>
  >;

export type ReasoningPart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseReasoningPart,
  RespExts,
  "reasoning"
>;

export type ReasoningPartEncoded = WithExtensionsEncoded<BaseReasoningPartEncoded>;

export const ReasoningPart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseReasoningPart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "reasoning">>;
  }
> =>
  BaseReasoningPart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "reasoning").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "ReasoningPart",
  }) satisfies Schema.Codec<
    ReasoningPart<RespExts>,
    ReasoningPartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "reasoning">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "reasoning">>
  >;

export type ReasoningEndPart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseReasoningEndPart,
  RespExts,
  "reasoning"
>;

export type ReasoningEndPartEncoded = WithExtensionsEncoded<BaseReasoningEndPartEncoded>;

export const ReasoningEndPart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseReasoningEndPart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "reasoning">>;
  }
> =>
  BaseReasoningEndPart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "reasoning").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "ReasoningEndPart",
  }) satisfies Schema.Codec<
    ReasoningEndPart<RespExts>,
    ReasoningEndPartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "reasoning">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "reasoning">>
  >;

export type FilePart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseFilePart,
  RespExts,
  "file"
>;

export type FilePartEncoded = WithExtensionsEncoded<BaseFilePartEncoded>;

export const FilePart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseFilePart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "file">>;
  }
> =>
  BaseFilePart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "file").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "FilePart",
  }) satisfies Schema.Codec<
    FilePart<RespExts>,
    FilePartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "file">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "file">>
  >;

export type ToolCallParts<
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
  ParametersMode extends BaseToolParametersMode = "decoded",
> = Readonly<
  BaseToolCallParts<ResponseTools<ToolExts>, ParametersMode> & {
    readonly extensions?: Schema.Struct.Type<ExtensionFields<RespExts, "toolCall">>;
  }
>;

export type ToolCallPartsEncoded = Readonly<
  BaseToolCallPartEncoded & {
    readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
  }
>;

export type ToolResultParts<
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
> = Readonly<
  BaseToolResultParts<ResponseTools<ToolExts>> & {
    readonly extensions?: Schema.Struct.Type<ExtensionFields<RespExts, "toolResult">>;
  }
>;

export type ToolResultPartsEncoded = Readonly<
  BaseToolResultPartEncoded & {
    readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
  }
>;

const ResponsePartTag = "~effect/ai/Response/Part";

const ToolCallPart = (name: string, params: Schema.Top, extensions: Schema.Top) =>
  BaseToolCallPart(name, params).pipe(
    Schema.fieldsAssign({ extensions: Schema.optional(extensions) }),
  );

const jsonString = (schema: Schema.Top) => Schema.fromJsonString(Schema.toCodecJson(schema));

const unknownJsonString = jsonString(Schema.Json);

const ModelOutput = Schema.Array(Prompt.ToolModelOutputPart);

const ToolResultPart = (
  name: string,
  success: Schema.Top,
  failure: Schema.Top,
  extensions: Schema.Top,
) => {
  const makeSchema = (result: Schema.Top, isFailure: boolean) => {
    const encodedResult = Schema.toEncoded(result);
    const decodedEncodedResult = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

    const common = {
      id: Schema.String,
      type: Schema.tag("tool-result"),
      isFailure: Schema.Literal(isFailure),
      name: Schema.Literal(name),
    };

    const decoded = Schema.Struct({
      ...common,
      [ResponsePartTag]: Schema.Literal(ResponsePartTag),
      result,
      providerExecuted: Schema.Boolean,
      metadata: BaseProviderMetadata,
      encodedResult: Schema.Json,
      modelOutput: Schema.optional(ModelOutput),
      preliminary: Schema.Boolean,
      extensions: Schema.optional(extensions),
    });

    const encoded = Schema.Struct({
      ...common,
      result: encodedResult,
      modelOutput: Schema.optional(Schema.toEncoded(ModelOutput)),
      providerExecuted: Schema.optional(Schema.Boolean),
      metadata: Schema.optional(BaseProviderMetadata),
      preliminary: Schema.optional(Schema.Boolean),
      extensions: Schema.optional(extensions),
    });

    return decoded.pipe(
      Schema.encodeTo(
        encoded,
        SchemaTransformation.transform({
          decode: (value) => ({
            ...value,
            [ResponsePartTag]: ResponsePartTag,
            providerExecuted: value.providerExecuted ?? false,
            metadata: value.metadata ?? {},
            encodedResult: decodedEncodedResult(value.result),
            preliminary: value.preliminary ?? false,
          }),
          encode: (value) => value,
        }),
      ),
    );
  };

  return Schema.Union([makeSchema(success, false), makeSchema(failure, true)]);
};

export const ToolCallParts = <
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
  ParametersMode extends BaseToolParametersMode = "decoded",
>(
  toolExts: ToolExts,
  respExts: RespExts,
  parametersMode?: ParametersMode,
): Schema.Codec<
  ToolCallParts<ToolExts, RespExts, ParametersMode>,
  ToolCallPartsEncoded,
  Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolCall">>,
  Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolCall">>
> => {
  const extensions = extensionSchema(respExts, "toolCall");
  const mode: BaseToolParametersMode = parametersMode ?? "decoded";

  const params = (parameters: ToolExtension.Any["parameters"]): Schema.Top => {
    switch (mode) {
      case "encoded":
        return unknownJsonString;
      case "opaque":
      case "deferred":
        return unknownJsonString;
      default:
        return jsonString(parameters);
    }
  };

  const parts: Array<Schema.Constraint> = Object.entries(toolExts).map(([name, ext]) =>
    ToolCallPart(name, params(ext.parameters), extensions),
  );

  const schema = parts.length === 0 ? Schema.Never : Schema.Union(parts);

  // SAFETY: `parts` has one tool call part schema for every tool extension and its tag.
  return schema.annotate({ identifier: "ToolCallParts" }) as Schema.Codec<
    ToolCallParts<ToolExts, RespExts, ParametersMode>,
    ToolCallPartsEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolCall">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolCall">>
  > satisfies Schema.Codec<
    ToolCallParts<ToolExts, RespExts, ParametersMode>,
    ToolCallPartsEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolCall">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolCall">>
  >;
};

export const ToolResultParts = <
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
>(
  toolExts: ToolExts,
  respExts: RespExts,
): Schema.Codec<
  ToolResultParts<ToolExts, RespExts>,
  ToolResultPartsEncoded,
  Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolResult">>,
  Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolResult">>
> => {
  const extensions = extensionSchema(respExts, "toolResult");

  const parts: Array<Schema.Constraint> = Object.entries(toolExts).map(([name, ext]) => {
    const tool = toResponseTool(ext);
    const success = jsonString(tool.successSchema);
    const failure = jsonString(Tool.failureResultSchema(tool));

    return ToolResultPart(name, success, failure, extensions);
  });

  const schema = parts.length === 0 ? Schema.Never : Schema.Union(parts);

  // SAFETY: `parts` has one tool result part schema for every tool extension and its tag.
  return schema.annotate({ identifier: "ToolResultParts" }) as Schema.Codec<
    ToolResultParts<ToolExts, RespExts>,
    ToolResultPartsEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolResult">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolResult">>
  > satisfies Schema.Codec<
    ToolResultParts<ToolExts, RespExts>,
    ToolResultPartsEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolResult">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolResult">>
  >;
};

export type ToolParamsEndPart<RespExts extends Record<string, Any>> = WithExtensions<
  BaseToolParamsEndPart,
  RespExts,
  "toolCall"
>;

export type ToolParamsEndPartEncoded = WithExtensionsEncoded<BaseToolParamsEndPartEncoded>;

export const ToolParamsEndPart = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Struct<
  typeof BaseToolParamsEndPart.fields & {
    readonly extensions: Schema.optional<ExtensionSchema<RespExts, "toolCall">>;
  }
> =>
  BaseToolParamsEndPart.pipe(
    Schema.fieldsAssign({
      extensions: extensionSchema(respExts, "toolCall").pipe(Schema.optional),
    }),
  ).annotate({
    identifier: "ToolParamsEndPart",
  }) satisfies Schema.Codec<
    ToolParamsEndPart<RespExts>,
    ToolParamsEndPartEncoded,
    Schema.Struct.DecodingServices<ExtensionFields<RespExts, "toolCall">>,
    Schema.Struct.EncodingServices<ExtensionFields<RespExts, "toolCall">>
  >;

export type Response<
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
  ParametersMode extends BaseToolParametersMode = "decoded",
> =
  | TextPart<RespExts>
  | ReasoningPart<RespExts>
  | FilePart<RespExts>
  | ToolCallParts<ToolExts, RespExts, ParametersMode>
  | ToolResultParts<ToolExts, RespExts>
  | BaseToolApprovalRequestPart
  | BaseDocumentSourcePart
  | BaseUrlSourcePart
  | BaseResponseMetadataPart
  | BaseFinishPart;

export type ResponseEncoded =
  | TextPartEncoded
  | ReasoningPartEncoded
  | FilePartEncoded
  | ToolCallPartsEncoded
  | ToolResultPartsEncoded
  | BaseToolApprovalRequestPartEncoded
  | BaseDocumentSourcePartEncoded
  | BaseUrlSourcePartEncoded
  | BaseResponseMetadataPartEncoded
  | BaseFinishPartEncoded;

export type ResponseDecodingServices<RespExts extends Record<string, Any>> = {
  [Kind in ResponseExtensionKind]: Schema.Struct.DecodingServices<ExtensionFields<RespExts, Kind>>;
}[ResponseExtensionKind];

export type ResponseEncodingServices<RespExts extends Record<string, Any>> = {
  [Kind in ResponseExtensionKind]: Schema.Struct.EncodingServices<ExtensionFields<RespExts, Kind>>;
}[ResponseExtensionKind];

export const Response = <
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
  ParametersMode extends BaseToolParametersMode = "decoded",
>(
  toolExts: ToolExts,
  respExts: RespExts,
  parametersMode?: ParametersMode,
): Schema.Codec<
  Response<ToolExts, RespExts, ParametersMode>,
  ResponseEncoded,
  ResponseDecodingServices<RespExts>,
  ResponseEncodingServices<RespExts>
> =>
  Schema.Union([
    TextPart(respExts),
    ReasoningPart(respExts),
    FilePart(respExts),
    ToolCallParts(toolExts, respExts, parametersMode),
    ToolResultParts(toolExts, respExts),
    BaseToolApprovalRequestPart,
    BaseDocumentSourcePart,
    BaseUrlSourcePart,
    BaseResponseMetadataPart,
    BaseFinishPart,
  ]).annotate({ identifier: "Response" }) satisfies Schema.Codec<
    Response<ToolExts, RespExts, ParametersMode>,
    ResponseEncoded,
    ResponseDecodingServices<RespExts>,
    ResponseEncodingServices<RespExts>
  >;

type StreamingChunk =
  | BaseTextStartPart
  | BaseTextDeltaPart
  | BaseReasoningStartPart
  | BaseReasoningDeltaPart
  | BaseToolParamsStartPart
  | BaseToolParamsDeltaPart;

type StreamingChunkEncoded =
  | BaseTextStartPartEncoded
  | BaseTextDeltaPartEncoded
  | BaseReasoningStartPartEncoded
  | BaseReasoningDeltaPartEncoded
  | BaseToolParamsStartPartEncoded
  | BaseToolParamsDeltaPartEncoded;

const streamingChunks: Schema.Codec<StreamingChunk, StreamingChunkEncoded> = Schema.Union([
  BaseTextStartPart,
  BaseTextDeltaPart,
  BaseReasoningStartPart,
  BaseReasoningDeltaPart,
  BaseToolParamsStartPart,
  BaseToolParamsDeltaPart,
]);

type StreamingEnd<RespExts extends Record<string, Any>> =
  | TextEndPart<RespExts>
  | ReasoningEndPart<RespExts>
  | ToolParamsEndPart<RespExts>;

type StreamingEndEncoded = TextEndPartEncoded | ReasoningEndPartEncoded | ToolParamsEndPartEncoded;

export type StreamingResponse<RespExts extends Record<string, Any>> =
  | StreamingChunk
  | StreamingEnd<RespExts>;

export type StreamingResponseEncoded = StreamingChunkEncoded | StreamingEndEncoded;

export const StreamingResponse = <RespExts extends Record<string, Any>>(
  respExts: RespExts,
): Schema.Union<
  readonly [
    typeof streamingChunks,
    Schema.Codec<
      StreamingEnd<RespExts>,
      StreamingEndEncoded,
      ResponseDecodingServices<RespExts>,
      ResponseEncodingServices<RespExts>
    >,
  ]
> =>
  Schema.Union([
    streamingChunks,
    Schema.Union([TextEndPart(respExts), ReasoningEndPart(respExts), ToolParamsEndPart(respExts)]),
  ]).annotate({ identifier: "StreamingResponse" }) satisfies Schema.Codec<
    StreamingResponse<RespExts>,
    StreamingResponseEncoded,
    ResponseDecodingServices<RespExts>,
    ResponseEncodingServices<RespExts>
  >;

export {
  DocumentSourcePart as BaseDocumentSourcePart,
  ErrorPart as BaseErrorPart,
  FilePart as BaseFilePart,
  FinishPart as BaseFinishPart,
  ReasoningDeltaPart as BaseReasoningDeltaPart,
  ReasoningEndPart as BaseReasoningEndPart,
  ReasoningPart as BaseReasoningPart,
  ReasoningStartPart as BaseReasoningStartPart,
  ResponseMetadataPart as BaseResponseMetadataPart,
  TextDeltaPart as BaseTextDeltaPart,
  TextEndPart as BaseTextEndPart,
  TextPart as BaseTextPart,
  TextStartPart as BaseTextStartPart,
  ToolApprovalRequestPart as BaseToolApprovalRequestPart,
  ToolCallPart as BaseToolCallPart,
  ToolParamsDeltaPart as BaseToolParamsDeltaPart,
  ToolParamsEndPart as BaseToolParamsEndPart,
  ToolParamsStartPart as BaseToolParamsStartPart,
  ToolResultPart as BaseToolResultPart,
  UrlSourcePart as BaseUrlSourcePart,
} from "effect/ai/Response";

export type {
  AllParts as BaseAllParts,
  AllPartsEncoded as BaseAllPartsEncoded,
  AnyPart as BaseAnyPart,
  AnyPartEncoded as BaseAnyPartEncoded,
  DocumentSourcePartEncoded as BaseDocumentSourcePartEncoded,
  DocumentSourcePartMetadata as BaseDocumentSourcePartMetadata,
  ErrorPartEncoded as BaseErrorPartEncoded,
  ErrorPartMetadata as BaseErrorPartMetadata,
  FilePartEncoded as BaseFilePartEncoded,
  FilePartMetadata as BaseFilePartMetadata,
  FinishPartEncoded as BaseFinishPartEncoded,
  FinishPartMetadata as BaseFinishPartMetadata,
  Part as BasePart,
  PartEncoded as BasePartEncoded,
  ReasoningDeltaPartEncoded as BaseReasoningDeltaPartEncoded,
  ReasoningDeltaPartMetadata as BaseReasoningDeltaPartMetadata,
  ReasoningEndPartEncoded as BaseReasoningEndPartEncoded,
  ReasoningEndPartMetadata as BaseReasoningEndPartMetadata,
  ReasoningPartEncoded as BaseReasoningPartEncoded,
  ReasoningPartMetadata as BaseReasoningPartMetadata,
  ReasoningStartPartEncoded as BaseReasoningStartPartEncoded,
  ReasoningStartPartMetadata as BaseReasoningStartPartMetadata,
  ResponseMetadataPartEncoded as BaseResponseMetadataPartEncoded,
  ResponseMetadataPartMetadata as BaseResponseMetadataPartMetadata,
  StreamPart as BaseStreamPart,
  StreamPartEncoded as BaseStreamPartEncoded,
  TextDeltaPartEncoded as BaseTextDeltaPartEncoded,
  TextDeltaPartMetadata as BaseTextDeltaPartMetadata,
  TextEndPartEncoded as BaseTextEndPartEncoded,
  TextEndPartMetadata as BaseTextEndPartMetadata,
  TextPartEncoded as BaseTextPartEncoded,
  TextPartMetadata as BaseTextPartMetadata,
  TextStartPartEncoded as BaseTextStartPartEncoded,
  TextStartPartMetadata as BaseTextStartPartMetadata,
  ToolApprovalRequestPartEncoded as BaseToolApprovalRequestPartEncoded,
  ToolApprovalRequestPartMetadata as BaseToolApprovalRequestPartMetadata,
  ToolCallPartEncoded as BaseToolCallPartEncoded,
  ToolCallPartMetadata as BaseToolCallPartMetadata,
  ToolCallParts as BaseToolCallParts,
  ToolParamsDeltaPartEncoded as BaseToolParamsDeltaPartEncoded,
  ToolParamsDeltaPartMetadata as BaseToolParamsDeltaPartMetadata,
  ToolParamsEndPartEncoded as BaseToolParamsEndPartEncoded,
  ToolParamsEndPartMetadata as BaseToolParamsEndPartMetadata,
  ToolParamsStartPartEncoded as BaseToolParamsStartPartEncoded,
  ToolParamsStartPartMetadata as BaseToolParamsStartPartMetadata,
  ToolResultPartEncoded as BaseToolResultPartEncoded,
  ToolResultPartMetadata as BaseToolResultPartMetadata,
  ToolResultParts as BaseToolResultParts,
  UrlSourcePartEncoded as BaseUrlSourcePartEncoded,
  UrlSourcePartMetadata as BaseUrlSourcePartMetadata,
} from "effect/ai/Response";
