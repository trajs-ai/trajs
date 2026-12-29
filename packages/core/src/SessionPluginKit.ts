import type { VersionedSchema } from "@trajs/utils";
import { Context, Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";
import type * as SessionExtension from "#/SessionExtension.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import type * as SessionPlugin from "#/SessionPlugin.ts";
import type * as Trajectory from "#/Trajectory.ts";

type DataOf<Schema> = Schema extends VersionedSchema.Any ? Schema["Type"] : never;

export type SessionData<Plugins extends SessionPlugin.Any> = Readonly<{
  [Plugin in Plugins as Plugin["produce"]["tag"]]: DataOf<Plugin["produce"]["session"]>;
}>;

export type CreateSession<Plugins extends SessionPlugin.Any, R = never> = (
  trajectory: Trajectory.UnknownTrajectory,
  context: SessionExtension.SessionMeta,
) => Effect.Effect<SessionData<Plugins>, PluginError, R>;

export type CreateSessionOf<Plugins extends SessionPlugin.Any> = CreateSession<
  Plugins,
  DependenciesOf<Plugins>
>;

export type RequirementsOf<Plugins extends SessionPlugin.Any> =
  SessionPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends SessionPlugin.Any> =
  SessionPlugin.DependenciesOf<Plugins>;

export type Any = SessionPluginKit<SessionPlugin.Any>;

type MergedProduce<Plugins extends SessionPlugin.Any> = SessionExtensionKit.SessionExtensionKit<{
  readonly [Plugin in Plugins as Plugin["produce"]["tag"]]: Plugin["produce"];
}>;

type AnyCreateSession<R> = (
  trajectory: Trajectory.UnknownTrajectory,
  context: SessionExtension.SessionMeta,
) => Effect.Effect<VersionedSchema.Any["Type"], PluginError, R>;

const mergeCreateSession = <R>(
  plugins: ReadonlyArray<{ readonly produce: SessionExtension.Any }>,
  handlers: ReadonlyArray<AnyCreateSession<R>>,
): CreateSession<SessionPlugin.Any, R> => {
  return (trajectory, context) =>
    Effect.gen(function* () {
      const entries: Array<readonly [string, VersionedSchema.Any["Type"]]> = [];

      for (let index = 0; index < plugins.length; index += 1) {
        const plugin = plugins[index];
        const handler = handlers[index];

        if (plugin === undefined || handler === undefined) continue;

        const data = yield* handler(trajectory, context);
        entries.push([plugin.produce.tag, data]);
      }

      // SAFETY: every collected entry is keyed by its extension tag and matches `SessionData`.
      return Object.fromEntries(entries) as SessionData<SessionPlugin.Any>;
    });
};

export class SessionPluginKit<Plugins extends SessionPlugin.Any> extends Effectable.Class<
  CreateSession<Plugins, DependenciesOf<Plugins>>,
  never,
  SessionPlugin.RequirementOf<Plugins>
> {
  readonly produce: MergedProduce<Plugins>;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(plugins: ReadonlyArray<Plugins> = []) {
    super();

    // SAFETY: merging the registered plugins' extensions yields their merged extension kit.
    this.produce = SessionExtensionKit.make(
      ...plugins.map((plugin) => plugin.produce),
    ) as MergedProduce<Plugins>;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    CreateSession<Plugins, DependenciesOf<Plugins>>,
    never,
    SessionPlugin.RequirementOf<Plugins>
  > {
    const { plugins } = this;

    return Effect.gen(function* () {
      const context = yield* Effect.context<SessionPlugin.RequirementOf<Plugins>>();

      const handlers = yield* Effect.forEach(plugins, (plugin) =>
        // SAFETY: every registered plugin's handler is part of this kit's `R`.
        (plugin as SessionPlugin.Any).asEffect().pipe(
          // SAFETY: the kit context contains every registered plugin's handler.
          Effect.provideContext(context as Context.Context<SessionPlugin.Handler<any, any, any>>),
        ),
      );

      // SAFETY: each plugin's handler takes the same arguments and returns its extension's data.
      const createSession = mergeCreateSession(
        plugins,
        handlers as ReadonlyArray<AnyCreateSession<DependenciesOf<Plugins>>>,
      );

      // SAFETY: the merged handler covers every plugin in the kit's plugin union.
      return createSession as CreateSession<Plugins, DependenciesOf<Plugins>>;
    });
  }
}

export const make = <const Plugins extends ReadonlyArray<SessionPlugin.Any>>(
  ...plugins: Plugins
): SessionPluginKit<Plugins[number]> =>
  // SAFETY: `Plugins` is the tuple of registered plugins, so its element union is `Plugins[number]`.
  new SessionPluginKit<Plugins[number]>(plugins);

export const empty: SessionPluginKit<never> = make();

type Merged<Kits extends ReadonlyArray<Any>> =
  Kits[number] extends SessionPluginKit<infer Plugins> ? Plugins : never;

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): SessionPluginKit<Merged<Kits>> =>
  // SAFETY: flattening the kits preserves the union of their plugins, matching `Merged`.
  new SessionPluginKit<Merged<Kits>>(kits.flatMap((kit) => kit.plugins) as any);
