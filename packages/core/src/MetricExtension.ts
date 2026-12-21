import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

import * as Metric from "#/Metric.ts";

export class MetricExtensionMetadata extends Schema.Class<
  MetricExtensionMetadata,
  { readonly brand: unique symbol }
>("MetricExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class MetricExtension<
  const Pkg extends string,
  const Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
>
  extends Pipeable.Class
{
  readonly kind = "MetricExtension" as const;
  readonly tag: `${Pkg}/${Id}`;
  readonly success: Success;
  readonly failure: Failure;

  readonly metadata: MetricExtensionMetadata;

  readonly metric: Metric.MetricSchema<MetricExtension<Pkg, Id, Success, Failure>>;
  readonly dataSchema: ReturnType<
    typeof VersionedSchema.TaggedUnion<{
      readonly Success: Success;
      readonly Failure: Failure;
    }>
  >;

  constructor({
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
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.success = success;
    this.failure = failure;
    this.dataSchema = VersionedSchema.TaggedUnion({ Success: success, Failure: failure });
    this.metadata = new MetricExtensionMetadata({ name, description });

    this.metric = Metric.Metric(this);
  }
}

export type Any = MetricExtension<string, string, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly success: Success;
  readonly failure: Failure;
}): MetricExtension<Pkg, Id, Success, Failure> => new MetricExtension(options);
