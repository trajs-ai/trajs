import { Schema } from "effect";

import type { IndexByKey, ValuesOf } from "#/internal/types.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";

type ExtsByTag<Exts> = IndexByKey<Exts, "tag">;

export type MetricExtkit<Exts extends Record<string, MetricExt.Any>> = Readonly<{
  exts: ExtsByTag<Exts>;
}>;

export const make = <Exts extends ReadonlyArray<MetricExt.Any>>(...exts: Exts) => {
  // SAFETY: every extension given is inserted under its own tag below, so the
  // record holds one extension per tag the kit names.
  const output = {} as Record<string, MetricExt.Any>;

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: `output` holds the extension of every tag in `Exts`.
  // `ExtsByTag` reads the extensions given as that record.
  return { exts: output } as MetricExtkit<ExtsByTag<Exts>>;
};

export type Any = MetricExtkit<Record<string, MetricExt.Any>>;

export const empty = make();

export type Empty = typeof empty;

export type Exts<K> = K extends MetricExtkit<infer Exts> ? Exts : never;

type MetricSchemaUnion<K extends Any> = Schema.Union<
  readonly Metric.MetricSchema<ValuesOf<K["exts"]>>[]
>;

export type DecodingServices<K extends Any> = MetricSchemaUnion<K>["DecodingServices"];

export type EncodingServices<K extends Any> = MetricSchemaUnion<K>["EncodingServices"];

export type Metrics<K extends Any> = MetricSchemaUnion<K>["Type"];

export type MetricsEncoded<K extends Any> = MetricSchemaUnion<K>["Encoded"];

export const Metrics = <K extends Any>(kit: K): MetricSchemaUnion<K> => {
  // SAFETY: every extension of the kit becomes one member of the union, exactly
  // as `MetricSchemaUnion<K>` names. `Object.values` erases the per-tag extension
  // type, so each member is widened to the schema the kit names for its tag.
  const members: ReadonlyArray<Metric.MetricSchema<ValuesOf<K["exts"]>>> = Object.values(
    kit.exts,
  ).map((ext) => Metric.Metric(ext) as any);

  return Schema.Union(members);
};

type ExtsMerged<Ks extends ReadonlyArray<Any>> = Ks extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? Omit<Head["exts"], keyof ExtsMerged<Tail>> & ExtsMerged<Tail>
  : {};

export type Merged<Ks extends ReadonlyArray<Any>> = MetricExtkit<ExtsMerged<Ks>>;

export const merge = <Ks extends ReadonlyArray<Any>>(...kits: Ks): Merged<Ks> => {
  // SAFETY: every extension of every kit is inserted under its own tag below,
  // so the record holds one extension per tag the kits name.
  const exts = {} as Record<string, MetricExt.Any>;

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds one extension per tag in `Ks`.
  // Where several kits name one tag, the latest kit keeps its extension.
  // `ExtsMerged` reads the kits as that record.
  return { exts } as Merged<Ks>;
};
