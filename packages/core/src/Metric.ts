import { Schema } from "effect";

import * as MetricExtension from "#/MetricExtension.ts";

export const MetricAttach = Schema.Struct({
  attach: Schema.optional(Schema.NonEmptyArray(Schema.String)),
});

export type MetricAttach = Schema.Schema.Type<typeof MetricAttach>;

export type MetricAttachEncoded = Schema.Codec.Encoded<typeof MetricAttach>;

export const UnknownMetric = Schema.Struct({
  _tag: Schema.String,
});

export type UnknownMetric = Schema.Schema.Type<typeof UnknownMetric>;

export type UnknownMetricEncoded = Schema.Codec.Encoded<typeof UnknownMetric>;

export type Metric<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? Schema.Schema.Type<MetricSchema<Ext>>
  : never;

export type MetricEncoded = Schema.Codec.Encoded<MetricSchema<MetricExtension.Any>>;

export type MetricSchema<Ext extends MetricExtension.Any> = Schema.TaggedStruct<
  Ext["tag"],
  { readonly data: Ext["dataSchema"] }
>;

export const Metric = <Ext extends MetricExtension.Any>(ext: Ext): MetricSchema<Ext> =>
  Schema.TaggedStruct(ext.tag, { data: ext.dataSchema });

export type Any = Metric<MetricExtension.Any>;

export type SuccessOf<Ext extends MetricExtension.Any> = Ext["success"];

export type FailureOf<Ext extends MetricExtension.Any> = Ext["failure"];
