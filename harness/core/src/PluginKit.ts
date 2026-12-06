import type * as Plugin from "#/Plugin.ts";

/**
 * The plugins registered on a harness, keyed by tag.
 *
 * The kit owns the registration, so the requirements of a registration are
 * read from one type instead of a bare record of plugins.
 *
 * @stability stable
 * @category models
 */
export interface PluginKit<Plugins extends Record<string, Plugin.Any>> {
  readonly plugins: Plugins;
}

/**
 * A {@link PluginKit} whose plugins are not statically known.
 *
 * @stability stable
 * @category models
 */
export type Any = PluginKit<Record<string, Plugin.Any>>;

/**
 * The plugins a kit holds.
 *
 * @stability stable
 * @category utility types
 */
export type Plugins<Kit extends Any> = Kit["plugins"];

/**
 * The services the plugins of a kit need, as one union.
 *
 * @stability stable
 * @category utility types
 */
export type Requirements<Kit extends Any> = {
  [Tag in keyof Plugins<Kit>]: Plugin.RequirementsOf<Plugins<Kit>[Tag]>;
}[keyof Plugins<Kit>];

type ByTag<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: { readonly [Tag in Plugins[I]["tag"]]: Plugins[I] };
};

type Merge<
  Records extends ReadonlyArray<Record<string, Plugin.Any>>,
  Acc extends Record<string, Plugin.Any> = {},
> = Records extends readonly [
  infer Head extends Record<string, Plugin.Any>,
  ...infer Tail extends ReadonlyArray<Record<string, Plugin.Any>>,
]
  ? Merge<Tail, Omit<Acc, keyof Head> & Head>
  : Acc;

/**
 * The plugins a kit holds after registering them in order.
 *
 * @stability stable
 * @category utility types
 */
export type Merged<Plugins extends ReadonlyArray<Plugin.Any>> = PluginKit<Merge<ByTag<Plugins>>>;

/**
 * Registers plugins by tag. Later plugins replace earlier ones with the same
 * tag.
 *
 * @stability stable
 * @category constructors
 */
export const make = <Plugins extends ReadonlyArray<Plugin.Any>>(
  ...plugins: Plugins
): Merged<Plugins> => {
  const keyed = Object.fromEntries(plugins.map((plugin) => [plugin.tag, plugin]));

  // SAFETY: each entry uses its plugin's tag, and `fromEntries` keeps the last
  // entry for each tag; `ByTag` reads the plugins in registration order.
  return { plugins: keyed as Merge<ByTag<Plugins>> };
};

/**
 * A kit with no plugins.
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
