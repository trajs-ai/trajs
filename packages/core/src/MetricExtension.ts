import { VersionedSchema } from "@trajs/utils";
import { Context, Layer, Schema } from "effect";

export class MetricExtensionMetadata extends Schema.Class<
  MetricExtensionMetadata,
  { readonly brand: unique symbol }
>("MetricExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type MetricExtension<
  Pkg extends string,
  Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
> = Readonly<{
  tag: `${Pkg}/${Id}`;
  success: Success;
  failure: Failure;
  dataSchema: ReturnType<
    typeof VersionedSchema.TaggedUnion<{
      readonly Success: Success;
      readonly Failure: Failure;
    }>
  >;
  metadata: MetricExtensionMetadata;
}>;

export type Any = MetricExtension<string, string, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
>({
  packageName,
  id,
  name,
  description,
  success,
  failure,
}: Readonly<{
  packageName: Pkg;
  id: Id;
  name?: string;
  description?: string;
  success: Success;
  failure: Failure;
}>) => {
  const Service = Context.Service<MetricExtension<Pkg, Id, Success, Failure>>(
    `${packageName}/${id}/MetricExtension`,
  );

  const extension: MetricExtension<Pkg, Id, Success, Failure> = {
    tag: `${packageName}/${id}` as const,
    success,
    failure,
    dataSchema: VersionedSchema.TaggedUnion({
      Success: success,
      Failure: failure,
    }),
    metadata: new MetricExtensionMetadata({ name, description }),
  };

  const layer = Layer.succeed(Service, extension);

  return Object.assign(Service, extension, { layer });
};
