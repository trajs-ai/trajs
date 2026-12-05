/**
 * Combines plugin declarations into the `extra` field of a Response or Session part.
 *
 * @stability stable
 */
import type * as ExtraExt from "#/ExtraExt.ts";

type Exts = Readonly<Record<string, ExtraExt.Any>>;

/**
 * Declarations available when constructing or reading a part.
 *
 * @stability stable
 * @category models
 */
export interface ExtraExtkit<E extends Exts> {
  readonly exts: E;
}

/**
 * An {@link ExtraExtkit} whose declarations are not statically known.
 *
 * @stability stable
 * @category models
 */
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

/**
 * Registers declarations by tag. Later declarations replace earlier ones with the same tag.
 *
 * @stability stable
 * @category constructors
 */
export const make = <Es extends ReadonlyArray<ExtraExt.Any>>(
  ...extensions: Es
): ExtraExtkit<Merge<ByTag<Es>>> => {
  const exts = Object.fromEntries(extensions.map((ext) => [ext.tag, ext]));

  // SAFETY: each entry uses its declaration's tag, and `fromEntries` keeps the last entry for each tag.
  return { exts: exts as Merge<ByTag<Es>> };
};

/**
 * An empty registry of extra declarations.
 *
 * @stability stable
 * @category constructors
 */
export const empty = make();

/**
 * The type of {@link empty}.
 *
 * @stability stable
 * @category utility types
 */
export type Empty = typeof empty;

type RecordsOf<Ks extends ReadonlyArray<Any>> = {
  [I in keyof Ks]: Ks[I]["exts"];
};

/**
 * Declarations retained after combining kits in order.
 *
 * @stability stable
 * @category utility types
 */
export type Merged<Ks extends ReadonlyArray<Any>> = ExtraExtkit<Merge<RecordsOf<Ks>>>;

/**
 * Combines kits, keeping the last declaration for each tag across both targets.
 *
 * @stability stable
 * @category merging
 */
export const merge = <Ks extends ReadonlyArray<Any>>(...kits: Ks): Merged<Ks> => {
  const exts: Record<string, ExtraExt.Any> = {};

  for (const kit of kits) Object.assign(exts, kit.exts);

  // SAFETY: assignment visits the kits in order and replaces each duplicate tag with its last declaration.
  return { exts: exts as Merge<RecordsOf<Ks>> };
};
