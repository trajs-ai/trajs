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

type ExtensionsOf<Kit extends Any> = Kit["exts"][keyof Kit["exts"]];

export type Tags<Kit extends Any> = keyof Kit["exts"];

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Kit["exts"][Tag] &
  MetricExtension.Any;

export type DecodingServices<Kit extends Any> =
  | ExtensionsOf<Kit>["success"]["DecodingServices"]
  | ExtensionsOf<Kit>["failure"]["DecodingServices"];

export type EncodingServices<Kit extends Any> =
  | ExtensionsOf<Kit>["success"]["EncodingServices"]
  | ExtensionsOf<Kit>["failure"]["EncodingServices"];

export type Metrics<Kit extends Any> =
  | MetricExtension.Metric<ExtensionsOf<Kit>>
  | MetricExtension.UnknownMetric;

export type MetricsEncoded = MetricExtension.MetricEncoded | MetricExtension.UnknownMetricEncoded;

export const Metrics = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<Metrics<Kit>, MetricsEncoded, DecodingServices<Kit>, EncodingServices<Kit>> => {
  // SAFETY: every extension is a union member and `UnknownMetric` is the fallback, so the
  // schema's type is exactly `Metrics`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Object.values(kit.exts).map((ext) => MetricExtension.Metric(ext)),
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
