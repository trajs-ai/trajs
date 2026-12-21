import type * as ResponseExtension from "#/ResponseExtension.ts";

export type ResponseExtensionKit<Exts extends ReadonlyArray<ResponseExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = ResponseExtensionKit<ReadonlyArray<ResponseExtension.Any>>;

export const make = <const Services extends ReadonlyArray<ResponseExtension.Any>>(
  ...services: Services
): ResponseExtensionKit<Services> => ({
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

export type Merged<Kits extends ReadonlyArray<Any>> = ResponseExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<ResponseExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
