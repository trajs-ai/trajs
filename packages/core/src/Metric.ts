import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

import * as MetricExtension from "#/MetricExtension.ts";

// The tagged union is built from untagged payloads, so the runtime schema comes
// from the builder and the type states the tagging it does.
const outcome = <Ext extends MetricExtension.Any>(ext: Ext) =>
  VersionedSchema.TaggedUnion({ Success: ext.success, Failure: ext.failure });

type MetricData<Ext extends MetricExtension.Any> =
  | (Schema.Schema.Type<Ext["success"]> & { readonly _tag: "Success" })
  | (Schema.Schema.Type<Ext["failure"]> & { readonly _tag: "Failure" });

export const MetricAttach = Schema.Struct({
  attach: Schema.optional(Schema.NonEmptyArray(Schema.String)),
});

export type MetricAttach = Schema.Schema.Type<typeof MetricAttach>;

export type MetricAttachEncoded = Schema.Codec.Encoded<typeof MetricAttach>;

// A metric of an extension the reader does not declare holds the tag alone.
export const UnknownMetric = Schema.Struct({
  _tag: Schema.String,
});

export type UnknownMetric = Schema.Schema.Type<typeof UnknownMetric>;

export type UnknownMetricEncoded = Schema.Codec.Encoded<typeof UnknownMetric>;

// Distributes over a union of extensions, so a metric keeps the tag of the
// extension whose data it holds.
export type Metric<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? {
      readonly _tag: Ext["tag"];
      readonly data: MetricData<Ext>;
    }
  : never;

export interface MetricEncoded {
  readonly _tag: string;
  readonly data: unknown;
}

// Distributes over a union of extensions, so every metric keeps its own tag and data.
export type MetricSchema<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? Schema.Codec<
      Metric<Ext>,
      MetricEncoded,
      Ext["success"]["DecodingServices"] | Ext["failure"]["DecodingServices"],
      Ext["success"]["EncodingServices"] | Ext["failure"]["EncodingServices"]
    >
  : never;

// SAFETY: the tagged fields are exactly the handwritten `Metric` and
// `MetricEncoded` shapes; TypeScript cannot relate the generic data union to
// `Schema.Codec`.
export const Metric = <Ext extends MetricExtension.Any>(ext: Ext): MetricSchema<Ext> =>
  Schema.TaggedStruct(ext.tag, { data: outcome(ext) }) as any;

export type Any = Metric<MetricExtension.Any>;

export type SuccessOf<Ext> =
  Ext extends MetricExtension.MetricExtension<string, string, infer Success, infer _Failure>
    ? Success
    : never;

export type FailureOf<Ext> =
  Ext extends MetricExtension.MetricExtension<string, string, infer _Success, infer Failure>
    ? Failure
    : never;
