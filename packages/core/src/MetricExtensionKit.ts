import { Schema } from "effect";

import type { IndexByKey } from "#/internal/types.ts";
import * as MetricExtension from "#/MetricExtension.ts";

export type MetricExtensionKit<Exts extends Record<string, MetricExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = MetricExtensionKit<Record<string, MetricExtension.Any>>;

const extsByTag = <Exts extends ReadonlyArray<MetricExtension.Any>>(
  ...exts: Exts
): IndexByKey<Exts, "tag"> =>
  // SAFETY: every extension is keyed by its tag.
  Object.fromEntries(exts.map((ext) => [ext.tag, ext] as const)) as IndexByKey<Exts, "tag">;

export const make = <const Services extends ReadonlyArray<MetricExtension.Any>>(
  ...services: Services
): MetricExtensionKit<IndexByKey<Services, "tag">> => ({
  exts: extsByTag(...services),
});

export const empty = make();

export type Empty = typeof empty;

type ExtensionOf<Kit extends Any> = Kit["exts"][keyof Kit["exts"]];

export type Extensions<Kit extends Any> = IndexByKey<Kit["exts"], "tag">;

export type Tags<Kit extends Any> = keyof Extensions<Kit>;

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Extensions<Kit>[Tag] &
  MetricExtension.Any;

export type DecodingServices<Kit extends Any> =
  | ExtensionOf<Kit>["success"]["DecodingServices"]
  | ExtensionOf<Kit>["failure"]["DecodingServices"];

export type EncodingServices<Kit extends Any> =
  | ExtensionOf<Kit>["success"]["EncodingServices"]
  | ExtensionOf<Kit>["failure"]["EncodingServices"];

type MetricsFor<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? MetricExtension.Metric<Ext>
  : never;

export type Metrics<Kit extends Any> = MetricsFor<ExtensionOf<Kit>> | MetricExtension.UnknownMetric;

export type MetricsEncoded = MetricExtension.MetricEncoded | MetricExtension.UnknownMetricEncoded;

export const Metrics = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<Metrics<Kit>, MetricsEncoded, DecodingServices<Kit>, EncodingServices<Kit>> => {
  // SAFETY: every extension is a union member and `UnknownMetric` is the fallback, so the
  // schema's type is exactly `Metrics`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Object.values(kit.exts).map((extension) => MetricExtension.Metric(extension)),
    MetricExtension.UnknownMetric,
  ]) as Schema.Codec<Metrics<Kit>, MetricsEncoded, DecodingServices<Kit>, EncodingServices<Kit>>;
};

type MergeRecords<U> = {
  readonly [Key in Extract<U extends unknown ? keyof U : never, string>]: Extract<
    U extends Record<Key, infer Value> ? Value : never,
    MetricExtension.Any
  >;
};

export type Merged<Kits extends ReadonlyArray<Any>> = MetricExtensionKit<
  IndexByKey<MergeRecords<Kits[number]["exts"]>, "tag">
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, MetricExtension.Any> = {};

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
