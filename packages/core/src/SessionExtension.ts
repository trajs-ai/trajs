import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

export class SessionExtensionMetadata extends Schema.Class<
  SessionExtensionMetadata,
  { readonly brand: unique symbol }
>("SessionExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class SessionExtension<
  const Pkg extends string,
  const Id extends string,
  Session extends VersionedSchema.Any,
>
  extends Pipeable.Class
{
  readonly kind = "SessionExtension" as const;
  readonly tag: `${Pkg}/${Id}`;
  readonly metadata: SessionExtensionMetadata;
  readonly session: Session;

  constructor({
    packageName,
    id,
    name,
    description,
    session,
  }: Readonly<{
    packageName: Pkg;
    id: Id;
    name?: string;
    description?: string;
    session: Session;
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.metadata = new SessionExtensionMetadata({ name, description });
    this.session = session;
  }
}

export type Any = SessionExtension<string, string, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Session extends VersionedSchema.Any,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly session: Session;
}): SessionExtension<Pkg, Id, Session> => new SessionExtension(options);
