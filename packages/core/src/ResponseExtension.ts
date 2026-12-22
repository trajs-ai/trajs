import type { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";
import { Response } from "effect/ai";

import type { ResponseTools } from "#/internal/tool-extension.ts";
import type * as ToolExtension from "#/ToolExtension.ts";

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

type ExtensionFields<RespExts extends Record<string, Any>, Kind extends ResponseExtensionKind> = {
  readonly [
    Ext in RespExts[keyof RespExts] as Kind extends keyof Ext["response"] ? Ext["tag"] : never
  ]: Schema.optional<NonNullable<Ext["response"][Kind]>>;
};

type WithExtensions<
  Part,
  RespExts extends Record<string, Any>,
  Kind extends ResponseExtensionKind,
> = Part & {
  readonly extensions?: Schema.Struct.Type<ExtensionFields<RespExts, Kind>>;
};

type WithExtensionsEncoded<Part> = Part & {
  readonly extensions?: Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;
};

export type TextParts<RespExts extends Record<string, Any>> = WithExtensions<
  Response.TextPart,
  RespExts,
  "text"
>;

export type TextPartsEncoded = WithExtensionsEncoded<Response.TextPartEncoded>;

export type ReasoningParts<RespExts extends Record<string, Any>> = WithExtensions<
  Response.ReasoningPart,
  RespExts,
  "reasoning"
>;

export type ReasoningPartsEncoded = WithExtensionsEncoded<Response.ReasoningPartEncoded>;

export type FileParts<RespExts extends Record<string, Any>> = WithExtensions<
  Response.FilePart,
  RespExts,
  "file"
>;

export type FilePartsEncoded = WithExtensionsEncoded<Response.FilePartEncoded>;

export type ToolCallParts<
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
  ParametersMode extends Response.ToolParametersMode = "decoded",
> = WithExtensions<
  Response.ToolCallParts<ResponseTools<ToolExts>, ParametersMode>,
  RespExts,
  "toolCall"
>;

export type ToolCallPartsEncoded = WithExtensionsEncoded<Response.ToolCallPartEncoded>;

export type ToolResultParts<
  ToolExts extends Record<string, ToolExtension.Any>,
  RespExts extends Record<string, Any>,
> = WithExtensions<Response.ToolResultParts<ResponseTools<ToolExts>>, RespExts, "toolResult">;

export type ToolResultPartsEncoded = WithExtensionsEncoded<Response.ToolResultPartEncoded>;
