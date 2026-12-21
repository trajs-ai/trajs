import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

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
  source?: VersionedSchema.Any;
}>;

export class ResponseExtension<
  const Pkg extends string,
  const Id extends string,
  const Schemas extends AnyResponseSchemas,
>
  extends Pipeable.Class
{
  readonly kind = "ResponseExtension" as const;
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
