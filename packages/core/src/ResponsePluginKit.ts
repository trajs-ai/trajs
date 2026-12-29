import type { VersionedSchema } from "@trajs/utils";
import { Context, Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";
import type * as ResponseExtension from "#/ResponseExtension.ts";
import * as ResponseExtensionKit from "#/ResponseExtensionKit.ts";
import type * as ResponsePlugin from "#/ResponsePlugin.ts";
import type * as Session from "#/Session.ts";
import type * as Trajectory from "#/Trajectory.ts";

type DataOf<Schema> = Schema extends VersionedSchema.Any ? Schema["Type"] : never;

export type ResponseData<Plugins extends ResponsePlugin.Any> = Readonly<
  Partial<{
    [Plugin in Plugins as Plugin["produce"]["tag"]]: {
      [Kind in keyof Plugin["produce"]["response"]]: DataOf<Plugin["produce"]["response"][Kind]>;
    }[keyof Plugin["produce"]["response"]];
  }>
>;

export type OnResponse<Plugins extends ResponsePlugin.Any, R = never> = (
  trajectory: Trajectory.UnknownTrajectory,
  part: Session.AnyResponsePart["response"],
) => Effect.Effect<ResponseData<Plugins>, PluginError, R>;

export type OnResponseOf<Plugins extends ResponsePlugin.Any> = OnResponse<
  Plugins,
  DependenciesOf<Plugins>
>;

export type RequirementsOf<Plugins extends ResponsePlugin.Any> =
  ResponsePlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends ResponsePlugin.Any> =
  ResponsePlugin.DependenciesOf<Plugins>;

export type Any = ResponsePluginKit<ResponsePlugin.Any>;

type MergedProduce<Plugins extends ResponsePlugin.Any> = ResponseExtensionKit.ResponseExtensionKit<{
  readonly [Plugin in Plugins as Plugin["produce"]["tag"]]: Plugin["produce"];
}>;

const kindOfPart = (
  part: Session.AnyResponsePart["response"],
): ResponseExtension.ResponseExtensionKind | undefined => {
  switch (part.type) {
    case "text":
      return "text";
    case "reasoning":
      return "reasoning";
    case "tool-call":
      return "toolCall";
    case "tool-result":
      return "toolResult";
    case "file":
      return "file";
    default:
      return undefined;
  }
};

type AnyHandlers<R> = Readonly<
  Record<
    string,
    (
      trajectory: Trajectory.UnknownTrajectory,
      part: Session.AnyResponsePart["response"],
    ) => Effect.Effect<VersionedSchema.Any["Type"], PluginError, R>
  >
>;

const mergeOnResponse = <R>(
  plugins: ReadonlyArray<{ readonly produce: ResponseExtension.Any }>,
  handlers: ReadonlyArray<AnyHandlers<R>>,
): OnResponse<ResponsePlugin.Any, R> => {
  return (trajectory, part) =>
    Effect.gen(function* () {
      const kind = kindOfPart(part);
      const entries: Array<readonly [string, VersionedSchema.Any["Type"]]> = [];

      if (kind !== undefined) {
        for (let index = 0; index < plugins.length; index += 1) {
          const plugin = plugins[index];

          if (plugin === undefined || plugin.produce.response[kind] === undefined) continue;

          const handler = handlers[index]?.[kind];

          if (handler === undefined) continue;

          const data = yield* handler(trajectory, part);
          entries.push([plugin.produce.tag, data]);
        }
      }

      // SAFETY: every collected entry is keyed by its extension tag and matches `ResponseData`.
      return Object.fromEntries(entries) as ResponseData<ResponsePlugin.Any>;
    });
};

export class ResponsePluginKit<Plugins extends ResponsePlugin.Any> extends Effectable.Class<
  OnResponse<Plugins, DependenciesOf<Plugins>>,
  never,
  ResponsePlugin.RequirementOf<Plugins>
> {
  readonly produce: MergedProduce<Plugins>;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(plugins: ReadonlyArray<Plugins> = []) {
    super();

    // SAFETY: merging the registered plugins' extensions yields their merged extension kit.
    this.produce = ResponseExtensionKit.make(
      ...plugins.map((plugin) => plugin.produce),
    ) as MergedProduce<Plugins>;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    OnResponse<Plugins, DependenciesOf<Plugins>>,
    never,
    ResponsePlugin.RequirementOf<Plugins>
  > {
    const { plugins } = this;

    return Effect.gen(function* () {
      const context = yield* Effect.context<ResponsePlugin.RequirementOf<Plugins>>();

      const handlers = yield* Effect.forEach(plugins, (plugin) =>
        // SAFETY: every registered plugin's handler is part of this kit's `R`.
        (plugin as ResponsePlugin.Any).asEffect().pipe(
          // SAFETY: the kit context contains every registered plugin's handler.
          Effect.provideContext(context as Context.Context<ResponsePlugin.Handler<any, any, any>>),
        ),
      );

      // SAFETY: each plugin's handlers are keyed by the kinds declared in its response extension.
      const onResponse = mergeOnResponse(
        plugins,
        handlers as ReadonlyArray<AnyHandlers<DependenciesOf<Plugins>>>,
      );

      // SAFETY: the merged handler covers every plugin in the kit's plugin union.
      return onResponse as OnResponse<Plugins, DependenciesOf<Plugins>>;
    });
  }
}

export const make = <const Plugins extends ReadonlyArray<ResponsePlugin.Any>>(
  ...plugins: Plugins
): ResponsePluginKit<Plugins[number]> =>
  // SAFETY: `Plugins` is the tuple of registered plugins, so its element union is `Plugins[number]`.
  new ResponsePluginKit<Plugins[number]>(plugins);

export const empty: ResponsePluginKit<never> = make();

type Merged<Kits extends ReadonlyArray<Any>> =
  Kits[number] extends ResponsePluginKit<infer Plugins> ? Plugins : never;

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): ResponsePluginKit<Merged<Kits>> =>
  // SAFETY: flattening the kits preserves the union of their plugins, matching `Merged`.
  new ResponsePluginKit<Merged<Kits>>(kits.flatMap((kit) => kit.plugins) as any);
