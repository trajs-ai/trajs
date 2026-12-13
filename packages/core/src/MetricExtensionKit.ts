import { Schema } from "effect";

import type { IndexByKey, ValuesOf } from "#/internal/types.ts";
import * as Undeclared from "#/internal/unknown.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtension from "#/MetricExtension.ts";

type ExtsByTag<Exts> = IndexByKey<Exts, "tag">;

export type MetricExtensionKit<Exts extends Record<string, MetricExtension.Any>> = Readonly<{
  exts: ExtsByTag<Exts>;
}>;

export const make = <Exts extends ReadonlyArray<MetricExtension.Any>>(...exts: Exts) => {
  // SAFETY: every extension given is inserted under its own tag below, so the
  // record holds one extension per tag the kit names.
  const output = {} as Record<string, MetricExtension.Any>;

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: `output` holds the extension of every tag in `Exts`.
  // `ExtsByTag` reads the extensions given as that record.
  return { exts: output } as MetricExtensionKit<ExtsByTag<Exts>>;
};

export type Any = MetricExtensionKit<Record<string, MetricExtension.Any>>;

export const empty = make();

export type Empty = typeof empty;

export type Extensions<Kit> = Kit extends MetricExtensionKit<infer Exts> ? Exts : never;

export type Tags<Kit> = Kit extends MetricExtensionKit<infer Exts> ? keyof Exts : never;

// `UnknownMetric` needs no services, so the outcomes state them all.
export type DecodingServices<Kit extends Any> =
  | ValuesOf<Kit["exts"]>["success"]["DecodingServices"]
  | ValuesOf<Kit["exts"]>["failure"]["DecodingServices"];

export type EncodingServices<Kit extends Any> =
  | ValuesOf<Kit["exts"]>["success"]["EncodingServices"]
  | ValuesOf<Kit["exts"]>["failure"]["EncodingServices"];

// Every metric the kit can carry, one per extension plus the unknown fallback.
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

  // SAFETY: every extension of the kit becomes one member of the union, and
  // `UnknownMetric` is the fallback member, so the schema's type is exactly the
  // union `Metrics` names. TypeScript leaves the union's own `Type` unresolved
  // while `Kit` is generic, so it cannot relate the two.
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
  // SAFETY: every extension of every kit is inserted under its own tag below,
  // so the record holds one extension per tag the kits name.
  const exts = {} as Record<string, MetricExtension.Any>;

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds one extension per tag in `Kits`.
  // Where several kits name one tag, the latest kit keeps its extension.
  // `ExtsMerged` reads the kits as that record.
  return { exts } as Merged<Kits>;
};
