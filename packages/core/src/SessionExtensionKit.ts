import type { IndexByKey } from "#/internal/types.ts";
import type * as SessionExtension from "#/SessionExtension.ts";

export type SessionExtensionKit<Exts extends Record<string, SessionExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = SessionExtensionKit<Record<string, SessionExtension.Any>>;

const extsByTag = <Exts extends ReadonlyArray<SessionExtension.Any>>(
  ...exts: Exts
): IndexByKey<Exts, "tag"> =>
  // SAFETY: every extension is keyed by its tag.
  Object.fromEntries(exts.map((ext) => [ext.tag, ext] as const)) as IndexByKey<Exts, "tag">;

export const make = <const Services extends ReadonlyArray<SessionExtension.Any>>(
  ...services: Services
): SessionExtensionKit<IndexByKey<Services, "tag">> => ({
  exts: extsByTag(...services),
});

export const empty = make();

export type Empty = typeof empty;

type MergeRecords<U> = {
  readonly [Key in Extract<U extends unknown ? keyof U : never, string>]: Extract<
    U extends Record<Key, infer Value> ? Value : never,
    SessionExtension.Any
  >;
};

export type Merged<Kits extends ReadonlyArray<Any>> = SessionExtensionKit<
  IndexByKey<MergeRecords<Kits[number]["exts"]>, "tag">
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, SessionExtension.Any> = {};

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
