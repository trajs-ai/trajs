import type * as ExtraExtension from "#/ExtraExtension.ts";

export type ExtraExtensionKit<Exts extends ReadonlyArray<ExtraExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = ExtraExtensionKit<ReadonlyArray<ExtraExtension.Any>>;

export const make = <const Services extends ReadonlyArray<ExtraExtension.Any>>(
  ...services: Services
): ExtraExtensionKit<Services> => ({
  exts: services,
});

export const empty = make();

export type Empty = typeof empty;

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = ExtraExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<ExtraExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
