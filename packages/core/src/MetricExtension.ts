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
  readonly dataSchema: ReturnType<
    typeof VersionedSchema.TaggedUnion<{
      readonly Success: Success;
      readonly Failure: Failure;
    }>
  >;
  readonly metadata: MetricExtensionMetadata;
  readonly make: Metric.MetricSchema<MetricExtension<Pkg, Id, Success, Failure>>["make"];

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly name?: string;
    readonly description?: string;
    readonly success: Success;
    readonly failure: Failure;
  }) {
    super();

    this.tag = `${options.packageName}/${options.id}` as const;
    this.success = options.success;
    this.failure = options.failure;
    this.dataSchema = VersionedSchema.TaggedUnion({
      Success: options.success,
      Failure: options.failure,
    });
    this.metadata = new MetricExtensionMetadata({
      name: options.name,
      description: options.description,
    });

    const schema = Metric.Metric<MetricExtension<Pkg, Id, Success, Failure>>(this);

    this.make = (...args) => schema.make(...args);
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
