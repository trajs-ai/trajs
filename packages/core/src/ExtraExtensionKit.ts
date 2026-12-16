import { Context, Layer } from "effect";

import type * as ExtraExtension from "#/ExtraExtension.ts";

type Service = Context.Key<ExtraExtension.Any, ExtraExtension.Any> &
  ExtraExtension.Any & {
    readonly layer: Layer.Layer<any>;
  };

export type ExtraExtensionKit<Exts extends ReadonlyArray<Service>> = Readonly<{
  exts: Exts;
}>;

export type Any = ExtraExtensionKit<ReadonlyArray<Service>>;

export const make = <const Services extends ReadonlyArray<Service>>(
  ...services: Services
): ExtraExtensionKit<Services> => ({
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

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = ExtraExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<Service> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's services.
  return { exts } as Merged<Kits>;
};
