import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

export class MetricExtensionMetadata extends Schema.TaggedClass<
  MetricExtensionMetadata,
  { readonly brand: unique symbol }
>()("MetricExtensionMetadata", {
  packageName: Schema.String,
  id: Schema.String,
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

  readonly metric: Schema.Codec<
    Metric<MetricExtension<Pkg, Id, Success, Failure>>,
    MetricEncoded,
    Schema.Codec.DecodingServices<MetricExtension<Pkg, Id, Success, Failure>["data"]>,
    Schema.Codec.EncodingServices<MetricExtension<Pkg, Id, Success, Failure>["data"]>
  >;
  readonly data: VersionedSchema.TaggedUnion<{
    readonly Success: Success;
    readonly Failure: Failure;
  }>;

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
    this.data = VersionedSchema.TaggedUnion({ Success: success, Failure: failure });
    this.metadata = new MetricExtensionMetadata({ packageName, id, name, description });

    this.metric = Metric<MetricExtension<Pkg, Id, Success, Failure>>(this);
  }
}

export type Any = MetricExtension<string, string, any, any>;

export type SuccessOf<Ext extends Any> = Ext["success"];

export type FailureOf<Ext extends Any> = Ext["failure"];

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

export type MetricAttach = Readonly<{
  attach?: readonly [string, ...Array<string>];
}>;

export type MetricAttachEncoded = Readonly<{
  attach?: readonly [string, ...Array<string>];
}>;

export const MetricAttach: Schema.Struct<{
  readonly attach: Schema.optional<Schema.NonEmptyArray<Schema.String>>;
}> = Schema.Struct({
  attach: Schema.optional(Schema.NonEmptyArray(Schema.String)),
}).annotate({ identifier: "MetricAttach" }) satisfies Schema.Codec<
  MetricAttach,
  MetricAttachEncoded
>;

export type UnknownMetric = Readonly<{
  _tag: string;
}>;

export type UnknownMetricEncoded = Readonly<{
  _tag: string;
}>;

export const UnknownMetric: Schema.Struct<{
  readonly _tag: Schema.String;
}> = Schema.Struct({ _tag: Schema.String }).annotate({
  identifier: "UnknownMetric",
}) satisfies Schema.Codec<UnknownMetric, UnknownMetricEncoded>;

export type Metric<Ext extends Any> = Readonly<{
  _tag: Ext["tag"];
  data: Ext["data"]["Type"];
}>;

export type MetricEncoded = Readonly<{
  _tag: string;
  data: VersionedSchema.Any["Encoded"];
}>;

export const Metric = <Ext extends Any>(
  ext: Ext,
): Schema.Codec<
  Metric<Ext>,
  MetricEncoded,
  Ext["data"]["DecodingServices"],
  Ext["data"]["EncodingServices"]
> =>
  Schema.TaggedStruct(ext.tag, {
    data: ext.data,
  }).annotate({ identifier: "Metric" }) satisfies Schema.Codec<
    Metric<Ext>,
    MetricEncoded,
    Ext["data"]["DecodingServices"],
    Ext["data"]["EncodingServices"]
  >;
