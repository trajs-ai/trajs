import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

export class ExtraExtensionMetadata extends Schema.Class<
  ExtraExtensionMetadata,
  { readonly brand: unique symbol }
>("ExtraExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class ExtraExtension<
  const Pkg extends string,
  const Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
>
  extends Pipeable.Class
{
  readonly kind = "ExtraExtension" as const;
  readonly tag: `${Pkg}/${Id}`;
  readonly metadata: ExtraExtensionMetadata;
  readonly response?: Response;
  readonly session?: Session;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly name?: string;
    readonly description?: string;
    readonly response?: Response;
    readonly session?: Session;
  }) {
    super();

    this.tag = `${options.packageName}/${options.id}` as const;
    this.metadata = new ExtraExtensionMetadata({
      name: options.name,
      description: options.description,
    });
    this.response = options.response;
    this.session = options.session;
  }
}

export type Any = ExtraExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly response?: Response;
  readonly session?: Session;
}): ExtraExtension<Pkg, Id, Response, Session> => new ExtraExtension(options);
