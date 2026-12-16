import { Context, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";
import type { IndexByKey, ValuesOf } from "#/internal/types.ts";
import * as Undeclared from "#/internal/unknown.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtension from "#/MetricExtension.ts";

type ExtsByTag<Exts> = IndexByKey<Exts, "tag">;

export type MetricExtensionKit<Exts extends Record<string, MetricExtension.Any>> = Readonly<{
  exts: ExtsByTag<Exts>;
}>;

export const make = <Exts extends ReadonlyArray<MetricExtension.Any>>(...exts: Exts) => {
  // SAFETY: each extension is inserted under its own tag, one per tag the kit names.
  const output = {} as Record<string, MetricExtension.Any>;

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: `output` holds the extension of every tag in `Exts`.
  return { exts: output } as MetricExtensionKit<ExtsByTag<Exts>>;
};

export const fromServices = <
  const Services extends ReadonlyArray<MetricExtension.Service<any, any, any, any>>,
>(
  ...services: Services
): ReturnType<typeof make<Internal.ExtensionsOf<Services>>> => {
  const exts = services.map((service) => Internal.extensionOf(service));

  // SAFETY: `Internal.extensionOf` returns the extension each service was created from.
  return make(...(exts as Internal.ExtensionsOf<Services>));
};

export type Any = MetricExtensionKit<Record<string, MetricExtension.Any>>;

export const empty = make();

export type Empty = typeof empty;

export type Requirements<Kit extends Any> = Kit extends Any
  ? {
      readonly [Tag in keyof Kit["exts"]]: MetricExtension.Ref<Kit["exts"][Tag]>;
    }[keyof Kit["exts"]]
  : never;

export const toContext = <Kit extends Any>(kit: Kit): Context.Context<Requirements<Kit>> =>
  Context.makeUnsafe<Requirements<Kit>>(
    new Map(
      Object.values(kit.exts).map((ext) => [
        Internal.serviceKey<MetricExtension.Ref<typeof ext>, typeof ext>("metric", ext).key,
        ext,
      ]),
    ),
  );

export type Extensions<Kit> = Kit extends MetricExtensionKit<infer Exts> ? Exts : never;

export type Tags<Kit> = Kit extends MetricExtensionKit<infer Exts> ? keyof Exts : never;

export type DecodingServices<Kit extends Any> =
  | ValuesOf<Kit["exts"]>["success"]["DecodingServices"]
  | ValuesOf<Kit["exts"]>["failure"]["DecodingServices"];

export type EncodingServices<Kit extends Any> =
  | ValuesOf<Kit["exts"]>["success"]["EncodingServices"]
  | ValuesOf<Kit["exts"]>["failure"]["EncodingServices"];

export type Metrics<Kit extends Any> = Metric.Metric<ValuesOf<Kit["exts"]>> | Metric.UnknownMetric;

export const Metrics = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Metrics<Kit>,
  Metric.MetricEncoded | Metric.UnknownMetricEncoded,
  DecodingServices<Kit>,
  EncodingServices<Kit>
> => {
  const unknown = Undeclared.undeclared(Metric.UnknownMetric, Object.keys(kit.exts), "Metric");

  // SAFETY: every extension is a union member and `UnknownMetric` is the fallback, so the
  // schema's type is exactly `Metrics`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Object.values(kit.exts).map((ext) => Metric.Metric(ext)),
    unknown,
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
  ? Omit<Head["exts"], keyof ExtsMerged<Tail>> & ExtsMerged<Tail>
  : {};

export type Merged<Kits extends ReadonlyArray<Any>> = MetricExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  // SAFETY: every extension of every kit is inserted under its own tag below.
  const exts = {} as Record<string, MetricExtension.Any>;

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds one extension per tag in `Kits`, the latest kit winning.
  return { exts } as Merged<Kits>;
};
