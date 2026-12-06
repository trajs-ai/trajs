import type * as Plugin from "#/Plugin.ts";

export interface PluginKit<Plugins extends Record<string, Plugin.Any>> {
  readonly plugins: Plugins;
}

export type Any = PluginKit<Record<string, Plugin.Any>>;

export type Plugins<Kit extends Any> = Kit["plugins"];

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

export type Merged<Plugins extends ReadonlyArray<Plugin.Any>> = PluginKit<Merge<ByTag<Plugins>>>;

export const make = <Plugins extends ReadonlyArray<Plugin.Any>>(
  ...plugins: Plugins
): Merged<Plugins> => {
  const keyed = Object.fromEntries(plugins.map((plugin) => [plugin.tag, plugin]));

  // SAFETY: each entry uses its plugin's tag, and `fromEntries` keeps the last
  // entry for each tag; `ByTag` reads the plugins in registration order.
  return { plugins: keyed as Merge<ByTag<Plugins>> };
};

export const empty = make();

export type Empty = typeof empty;
