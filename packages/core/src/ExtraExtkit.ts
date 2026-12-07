import type * as ExtraExt from "#/ExtraExt.ts";

type Exts = Readonly<Record<string, ExtraExt.Any>>;

export interface ExtraExtkit<E extends Exts> {
  readonly exts: E;
}

export type Any = ExtraExtkit<Exts>;

type Merge<Records extends ReadonlyArray<Exts>, Acc extends Exts = {}> = Records extends readonly [
  infer Head extends Exts,
  ...infer Tail extends ReadonlyArray<Exts>,
]
  ? Merge<Tail, Omit<Acc, keyof Head> & Head>
  : Acc;

type ByTag<Es extends ReadonlyArray<ExtraExt.Any>> = {
  [I in keyof Es]: { readonly [Tag in Es[I]["tag"]]: Es[I] };
};

export const make = <Es extends ReadonlyArray<ExtraExt.Any>>(
  ...extensions: Es
): ExtraExtkit<Merge<ByTag<Es>>> => {
  const exts = Object.fromEntries(extensions.map((ext) => [ext.tag, ext]));

  // SAFETY: each entry uses its declaration's tag, and `fromEntries` keeps the last entry for each tag.
  return { exts: exts as Merge<ByTag<Es>> };
};

export const empty = make();

export type Empty = typeof empty;

type RecordsOf<Ks extends ReadonlyArray<Any>> = {
  [I in keyof Ks]: Ks[I]["exts"];
};

export type Merged<Ks extends ReadonlyArray<Any>> = ExtraExtkit<Merge<RecordsOf<Ks>>>;

export const merge = <Ks extends ReadonlyArray<Any>>(...kits: Ks): Merged<Ks> => {
  const exts: Record<string, ExtraExt.Any> = {};

  for (const kit of kits) Object.assign(exts, kit.exts);

  // SAFETY: assignment visits the kits in order and replaces each duplicate tag with its last declaration.
  return { exts: exts as Merge<RecordsOf<Ks>> };
};
