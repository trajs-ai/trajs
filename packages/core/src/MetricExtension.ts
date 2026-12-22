import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

export const MetricAttach = Schema.Struct({
  attach: Schema.optional(Schema.NonEmptyArray(Schema.String)),
});

export type MetricAttach = Schema.Schema.Type<typeof MetricAttach>;

export type MetricAttachEncoded = Schema.Codec.Encoded<typeof MetricAttach>;

export const UnknownMetric = Schema.Struct({ _tag: Schema.String });

export type UnknownMetric = Schema.Schema.Type<typeof UnknownMetric>;

export type UnknownMetricEncoded = Schema.Codec.Encoded<typeof UnknownMetric>;

export type MetricEncoded = Schema.Codec.Encoded<MetricSchema<Any>>;

export type MetricSchema<Ext extends Any> = Schema.TaggedStruct<
  Ext["tag"],
  { readonly data: Ext["dataSchema"] }
>;

export type Metric<Ext extends Any> = Schema.Schema.Type<MetricSchema<Ext>>;

export type AnyMetric = Metric<Any>;

export const Metric = <Ext extends Any>({ tag, dataSchema }: Ext): MetricSchema<Ext> =>
  Schema.TaggedStruct(tag, { data: dataSchema });

export type SuccessOf<Ext extends Any> = Ext["success"];

export type FailureOf<Ext extends Any> = Ext["failure"];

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
> extends Data.TaggedClass("MetricExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly success: Success;
  readonly failure: Failure;

  readonly metadata: MetricExtensionMetadata;

  readonly metric: MetricSchema<MetricExtension<Pkg, Id, Success, Failure>>;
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

    this.metric = Metric(this);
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
