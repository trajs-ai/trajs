import { Schema } from "effect";

import * as MetricExtension from "#/MetricExtension.ts";

export type MetricExtensionKit<Exts extends ReadonlyArray<MetricExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = MetricExtensionKit<ReadonlyArray<MetricExtension.Any>>;

export const make = <const Services extends ReadonlyArray<MetricExtension.Any>>(
  ...services: Services
): MetricExtensionKit<Services> => ({
  exts: services,
});

export const empty = make();

export type Empty = typeof empty;

type ExtensionOf<Kit extends Any> = Kit["exts"][number];

export type Extensions<Kit extends Any> = {
  readonly [Extension in ExtensionOf<Kit> as Extension["tag"]]: Extension;
};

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

export const Metrics = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Metrics<Kit>,
  MetricExtension.MetricEncoded | MetricExtension.UnknownMetricEncoded,
  DecodingServices<Kit>,
  EncodingServices<Kit>
> => {
  const byTag = new Map<string, MetricExtension.Any>();

  for (const extension of kit.exts) {
    byTag.set(extension.tag, extension);
  }

  // SAFETY: every extension is a union member and `UnknownMetric` is the fallback, so the
  // schema's type is exactly `Metrics`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Array.from(byTag.values(), (extension) => MetricExtension.Metric(extension)),
    MetricExtension.UnknownMetric,
  ]) as Schema.Codec<
    Metrics<Kit>,
    MetricExtension.MetricEncoded | MetricExtension.UnknownMetricEncoded,
    DecodingServices<Kit>,
    EncodingServices<Kit>
  >;
};

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = MetricExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<MetricExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
