import type { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

export class ResponseExtensionMetadata extends Schema.TaggedClass<
  ResponseExtensionMetadata,
  { readonly brand: unique symbol }
>()("ResponseExtensionMetadata", {
  packageName: Schema.String,
  id: Schema.String,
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
    this.metadata = new ResponseExtensionMetadata({ packageName, id, name, description });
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

export * from "#/Response.ts";
