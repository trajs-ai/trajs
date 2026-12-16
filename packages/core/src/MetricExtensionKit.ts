import { Context, Layer, Schema } from "effect";

import * as Metric from "#/Metric.ts";
import * as MetricExtension from "#/MetricExtension.ts";

type Service = Context.Key<MetricExtension.Any, MetricExtension.Any> &
  MetricExtension.Any & {
    readonly layer: Layer.Layer<any>;
  };

export type MetricExtensionKit<Exts extends ReadonlyArray<Service>> = Readonly<{
  exts: Exts;
}>;

export type Any = MetricExtensionKit<ReadonlyArray<Service>>;

export const make = <const Services extends ReadonlyArray<Service>>(
  ...services: Services
): MetricExtensionKit<Services> => ({
  exts: services,
});

export const empty = make();

export type Empty = typeof empty;

type ExtensionOf<Kit extends Any> = Kit["exts"][number]["Identifier"];

export type Requirements<Kit extends Any> = ExtensionOf<Kit>;

export const toContext = <Kit extends Any>(kit: Kit): Layer.Layer<Requirements<Kit>> => {
  const [first, ...rest] = kit.exts;

  if (first === undefined) {
    // SAFETY: an empty kit has no requirements, so `Layer.empty` fits any `Requirements<Kit>`.
    return Layer.empty as Layer.Layer<Requirements<Kit>>;
  }

  const layers: [Layer.Layer<any>, ...Array<Layer.Layer<any>>] = [
    first.layer,
    ...rest.map((service) => service.layer),
  ];

  // SAFETY: the merged layer provides exactly the identifier of every service in `kit`.
  return Layer.mergeAll(...layers) as Layer.Layer<Requirements<Kit>>;
};

export type Extensions<Kit extends Any> = {
  readonly [Extension in ExtensionOf<Kit> as Extension["tag"]]: Extension;
};

export type Tags<Kit extends Any> = keyof Extensions<Kit>;

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Extract<
  ExtensionOf<Kit>,
  { readonly tag: Tag }
> &
  MetricExtension.Any;

export type DecodingServices<Kit extends Any> =
  | ExtensionOf<Kit>["success"]["DecodingServices"]
  | ExtensionOf<Kit>["failure"]["DecodingServices"];

export type EncodingServices<Kit extends Any> =
  | ExtensionOf<Kit>["success"]["EncodingServices"]
  | ExtensionOf<Kit>["failure"]["EncodingServices"];

export type Metrics<Kit extends Any> = Metric.Metric<ExtensionOf<Kit>> | Metric.UnknownMetric;

export const Metrics = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Metrics<Kit>,
  Metric.MetricEncoded | Metric.UnknownMetricEncoded,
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
    ...Array.from(byTag.values(), (extension) => Metric.Metric(extension)),
    Metric.UnknownMetric,
  ]) as Schema.Codec<
    Metrics<Kit>,
    Metric.MetricEncoded | Metric.UnknownMetricEncoded,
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
  const exts: ReadonlyArray<Service> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's services.
  return { exts } as Merged<Kits>;
};
