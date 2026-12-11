import * as ExtensionKits from "@trajs/core/ExtensionKits";
import type { Effect } from "effect";

import type * as Plugin from "#/Plugin.ts";

export interface PluginKit<
  Plugins extends Record<string, Plugin.Any>,
  Extkits extends ExtensionKits.Any,
> {
  readonly plugins: Plugins;

  // The extkits of every registered plugin, merged.
  readonly extkits: Extkits;
}

export type Any = PluginKit<Record<string, Plugin.Any>, ExtensionKits.Any>;

export type Plugins<Kit extends Any> = Kit["plugins"];

export type ExtkitsOf<Kit extends Any> = Kit["extkits"];

export type Requirements<Kit extends Any> = {
  [Tag in keyof Plugins<Kit>]: Effect.Services<Plugins<Kit>[Tag]>;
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

// A plugin reads what every plugin writes, so the trajectory holds both kits.
// Producing comes last, so a tag takes the declaration of the plugin that
// produces it over the one that only consumes it.
type ConsumesOf<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: Plugins[I]["consume"];
};

type ProducesOf<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: Plugins[I]["produce"];
};

type PluginExtkitsOf<Plugins extends ReadonlyArray<Plugin.Any>> = [
  ...ConsumesOf<Plugins>,
  ...ProducesOf<Plugins>,
];

export type Merged<Plugins extends ReadonlyArray<Plugin.Any>> = PluginKit<
  Merge<ByTag<Plugins>>,
  ExtensionKits.Merge<PluginExtkitsOf<Plugins>>
>;

export const make = <Plugins extends ReadonlyArray<Plugin.Any>>(
  ...plugins: Plugins
): Merged<Plugins> => {
  const keyed = Object.fromEntries(plugins.map((plugin) => [plugin.tag, plugin]));

  // SAFETY: `map` keeps the order and length of `Plugins`, so each list holds
  // one kit per plugin, in the tuple positions the two `...Of` types name.
  const extkits = ExtensionKits.merge(
    ...(plugins.map((plugin) => plugin.consume) as ConsumesOf<Plugins>),
    ...(plugins.map((plugin) => plugin.produce) as ProducesOf<Plugins>),
  );

  // SAFETY: each entry uses its plugin's tag, and `fromEntries` keeps the last
  // entry for each tag; `ByTag` reads the plugins in registration order.
  return { plugins: keyed as Merge<ByTag<Plugins>>, extkits };
};

export const empty = make();

export type Empty = typeof empty;
