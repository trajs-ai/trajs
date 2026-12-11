import type * as ExtraExtension from "#/ExtraExtension.ts";

type Extensions = Readonly<Record<string, ExtraExtension.Any>>;

export interface ExtraExtensionKit<Exts extends Extensions> {
  readonly exts: Exts;
}

export type Any = ExtraExtensionKit<Extensions>;

type Merge<
  Records extends ReadonlyArray<Extensions>,
  Acc extends Extensions = {},
> = Records extends readonly [
  infer Head extends Extensions,
  ...infer Tail extends ReadonlyArray<Extensions>,
]
  ? Merge<Tail, Omit<Acc, keyof Head> & Head>
  : Acc;

type ByTag<Exts extends ReadonlyArray<ExtraExtension.Any>> = {
  [Index in keyof Exts]: { readonly [Tag in Exts[Index]["tag"]]: Exts[Index] };
};

export const make = <Exts extends ReadonlyArray<ExtraExtension.Any>>(
  ...extensions: Exts
): ExtraExtensionKit<Merge<ByTag<Exts>>> => {
  const exts = Object.fromEntries(extensions.map((ext) => [ext.tag, ext]));

  // SAFETY: each entry uses its declaration's tag, and `fromEntries` keeps the last entry for each tag.
  return { exts: exts as Merge<ByTag<Exts>> };
};

export const empty = make();

export type Empty = typeof empty;

type RecordsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["exts"];
};

export type Merged<Kits extends ReadonlyArray<Any>> = ExtraExtensionKit<Merge<RecordsOf<Kits>>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, ExtraExtension.Any> = {};

  for (const kit of kits) Object.assign(exts, kit.exts);

  // SAFETY: assignment visits the kits in order and replaces each duplicate tag with its last declaration.
  return { exts: exts as Merge<RecordsOf<Kits>> };
};
