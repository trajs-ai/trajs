import { VersionedSchema } from "@trajs/utils";
import { Context, Layer, Schema } from "effect";

export class ExtraExtensionMetadata extends Schema.Class<
  ExtraExtensionMetadata,
  { readonly brand: unique symbol }
>("ExtraExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type ExtraExtension<
  Pkg extends string,
  Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
> = Readonly<{
  tag: `${Pkg}/${Id}`;
  metadata: ExtraExtensionMetadata;
  response?: Response;
  session?: Session;
}>;

export type Any = ExtraExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
>({
  packageName,
  id,
  name,
  description,
  response,
  session,
}: Readonly<{
  packageName: Pkg;
  id: Id;
  name?: string;
  description?: string;
  response?: Response;
  session?: Session;
}>) => {
  const Service = Context.Service<ExtraExtension<Pkg, Id, Response, Session>>(
    `${packageName}/${id}/ExtraExtension`,
  );

  const extension: ExtraExtension<Pkg, Id, Response, Session> = {
    tag: `${packageName}/${id}` as const,
    metadata: new ExtraExtensionMetadata({ name, description }),
    response,
    session,
  };

  const layer = Layer.succeed(Service, extension);

  return Object.assign(Service, extension, { layer });
};
