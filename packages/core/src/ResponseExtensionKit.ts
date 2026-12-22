import type { IndexByKey } from "#/internal/types.ts";
import type * as ResponseExtension from "#/ResponseExtension.ts";

export type ResponseExtensionKit<Exts extends Record<string, ResponseExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = ResponseExtensionKit<Record<string, ResponseExtension.Any>>;

const extsByTag = <Exts extends ReadonlyArray<ResponseExtension.Any>>(
  ...exts: Exts
): IndexByKey<Exts, "tag"> =>
  // SAFETY: every extension is keyed by its tag.
  Object.fromEntries(exts.map((ext) => [ext.tag, ext] as const)) as IndexByKey<Exts, "tag">;

export const make = <const Services extends ReadonlyArray<ResponseExtension.Any>>(
  ...services: Services
): ResponseExtensionKit<IndexByKey<Services, "tag">> => ({
  exts: extsByTag(...services),
});

export const empty = make();

export type Empty = typeof empty;

type MergeRecords<U> = {
  readonly [Key in Extract<U extends unknown ? keyof U : never, string>]: Extract<
    U extends Record<Key, infer Value> ? Value : never,
    ResponseExtension.Any
  >;
};

export type Merged<Kits extends ReadonlyArray<Any>> = ResponseExtensionKit<
  IndexByKey<MergeRecords<Kits[number]["exts"]>, "tag">
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, ResponseExtension.Any> = {};

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
