import type * as SessionExtension from "#/SessionExtension.ts";

export type SessionExtensionKit<Exts extends ReadonlyArray<SessionExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = SessionExtensionKit<ReadonlyArray<SessionExtension.Any>>;

export const make = <const Services extends ReadonlyArray<SessionExtension.Any>>(
  ...services: Services
): SessionExtensionKit<Services> => ({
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

export type Merged<Kits extends ReadonlyArray<Any>> = SessionExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<SessionExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
