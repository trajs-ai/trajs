import {
  type EventExtension,
  type ExtensionKits,
  type ExtraExtension,
  type MetricExtension,
  type ProduceError,
  type Prompt,
  type Tool,
  type ToolExtension,
  type ToolExtensionKit,
  type Toolkit,
  type TrajectoryFile,
} from "@trajs/core";
import { Chunk, Context, Effect, Iterable, Layer, Pipeable, type Types } from "effect";

import type * as EventPlugin from "#/EventPlugin.ts";
import type * as MetricPlugin from "#/MetricPlugin.ts";
import type * as PluginError from "#/PluginError.ts";
import type * as ToolRegistry from "#/ToolRegistry.ts";
import type * as ToolRuntime from "#/ToolRuntime.ts";

export type HarnessError = PluginError.PluginError | ProduceError;

export interface Harness<
  Extkits extends ExtensionKits.Any,
  R = never,
  E = HarnessError,
  Ext extends Extension = Extension,
>
  extends Pipeable.Pipeable {
  readonly run: (input: Prompt.Prompt) => Effect.Effect<void, E, R>;

  readonly trajectory: Effect.Effect<TrajectoryFile.TrajectoryFile<Extkits>, E, R>;

  readonly [Registrations]?: Registrations<Ext>;
}

export class UnknownHarness extends Context.Service<UnknownHarness, Harness<ExtensionKits.Any>>()(
  "@trajs/harness/UnknownHarness",
) {}

type Extension = EventExtension.Any | ToolExtension.Any | MetricExtension.Any | ExtraExtension.Any;

declare const PluginRequiredTypeId: unique symbol;

export interface PluginRequired<Ext extends Extension> {
  readonly [PluginRequiredTypeId]: Ext;
}

type RequiredByPlugin<Ext extends Extension> = Ext extends Extension ? PluginRequired<Ext> : never;

export const requireExtension = <Ext extends Extension>(extension: Ext) =>
  Context.Service<RequiredByPlugin<Ext>, Ext>(`${extension.tag}/${extension.kind}/PluginRequired`);

// A literal tag requires a property. A dynamic tag can match an empty record.
type Known<Ext extends Extension> = Ext extends Extension
  ? {} extends Record<Ext["tag"], Ext>
    ? never
    : Ext
  : never;

type Declared<Exts extends ReadonlyArray<Extension>> = {
  [Index in keyof Exts & `${number}`]: Types.IsUnion<Exts[Index]["tag"]> extends true
    ? never
    : Known<Exts[Index]>;
}[keyof Exts & `${number}`];

type DeclaredTools<
  Registry extends AnyToolRegistry,
  Kit = Chunk.Chunk.Infer<Registry["extensionKits"]>,
> =
  Types.IsUnion<Registry> extends true
    ? never
    : Kit extends ToolExtensionKit.Any
      ? Declared<Kit["exts"]>
      : never;

type Tools = Effect.Success<ToolRegistry.ToolRegistry>["tools"];

type HandlerServices<T extends Record<string, Tool.Any>> = Tool.HandlerServices<
  T[keyof T & string]
>;

type AnyToolRegistry = ToolRegistry.ToolRegistry<any, any, unknown, unknown>;

type OnResponse = EventPlugin.OnResponseOf<EventPlugin.Any>;

type MetricProducer = MetricPlugin.ProducerOf<MetricPlugin.Any>;

type Registration<R = unknown, E = unknown, T extends Record<string, Tool.Any> = any> =
  | { readonly event: Effect.Effect<OnResponse, E, R> }
  | { readonly metric: Effect.Effect<MetricProducer, E, R> }
  | { readonly registry: Effect.Effect<Toolkit.WithHandler<T>, E, R> }
  | { readonly runtime: ToolRuntime.ToolRuntime<string, string, any, E, R> };

const Registrations = Symbol("~trajs/harness/Registrations");

interface Registrations<
  Ext extends Extension,
  Extkits extends ExtensionKits.Any = ExtensionKits.Any,
  R = unknown,
  E = unknown,
  T extends Record<string, Tool.Any> = any,
> {
  readonly initial: Harness<Extkits, R, E>;
  readonly exts: Chunk.Chunk<Ext>;
  readonly plugins: Chunk.NonEmptyChunk<Registration<R, E, T>>;
}

type Updated<Extkits extends ExtensionKits.Any, R, E, Ext extends Extension> = Harness<
  Extkits,
  Exclude<R, RequiredByPlugin<Ext>>,
  E,
  Ext
>;

const pluginLayer = <Ext extends Extension>(exts: Chunk.Chunk<Ext>) =>
  Layer.syncContext(() =>
    Context.mergeAll(
      ...Array.from(exts, (extension) => requireExtension(extension).context(extension)),
    ),
  );

const toolSource = (
  sources: ReadonlyArray<Toolkit.WithHandler<Tools>>,
): Toolkit.WithHandler<Tools> => {
  if (sources.length === 1) return sources[0];

  const tools: Tools = {};
  const routes = new Map<string, Toolkit.WithHandler<Tools>>();

  for (const source of sources) {
    for (const [name, tool] of Object.entries(source.tools)) {
      if (routes.has(name)) throw new Error(`Duplicate tool name: ${name}`);

      Object.defineProperty(tools, name, { value: tool, enumerable: true });
      routes.set(name, source);
    }
  }

  return {
    tools,
    handle: (name, params, toolCallId, options) =>
      routes.get(name)!.handle(name, params, toolCallId, options),
  };
};

const buildPlugins = <R, E>(plugins: Chunk.Chunk<Registration<R, E, Tools>>) =>
  Effect.gen(function* () {
    const onResponse: Array<OnResponse> = [];
    const metrics: Array<MetricProducer> = [];
    const tools: Array<Toolkit.WithHandler<Tools>> = [];
    const runtimes: Array<ToolRuntime.ToolRuntime<string, string, any, E, R>> = [];

    for (const plugin of plugins) {
      if ("event" in plugin) onResponse.push(yield* plugin.event);
      else if ("metric" in plugin) metrics.push(yield* plugin.metric);
      else if ("registry" in plugin) tools.push(yield* plugin.registry);
      else runtimes.push(plugin.runtime);
    }

    if (runtimes.length === 0) return { onResponse, metrics, tools, exposed: [] };

    const source = toolSource(tools);
    const exposed = yield* Effect.forEach(runtimes, (runtime) => runtime.expose(source));

    return { onResponse, metrics, tools, exposed };
  });

const Plugins =
  Context.Service<Effect.Success<ReturnType<typeof buildPlugins>>>("@trajs/harness/Plugins");

const update = <Output extends ExtensionKits.Any, R, E, Ext extends Extension>(
  self: Harness<ExtensionKits.Any, unknown, unknown>,
  plugin: Registration,
  exts: Iterable<Extension> = [],
): Updated<Output, R, E, Ext> => {
  const previous = self[Registrations];

  // SAFETY: each combinator carries forward the declarations, services and errors of every registration.
  const registrations = {
    initial: previous?.initial ?? self,
    exts: (previous?.exts ?? Chunk.empty()).pipe(Chunk.appendAll(Chunk.fromIterable(exts))),
    plugins: (previous?.plugins ?? Chunk.empty()).pipe(Chunk.append(plugin)),
  } as Registrations<Ext, Output, R | RequiredByPlugin<Ext>, E, Tools>;

  const layer = pluginLayer(registrations.exts);
  const plugins = buildPlugins(registrations.plugins);

  const provide = <A>(effect: Effect.Effect<A, E, R | RequiredByPlugin<Ext>>) =>
    effect.pipe(Effect.provideServiceEffect(Plugins, plugins), Effect.provide(layer));

  return {
    ...Pipeable.Prototype,
    [Registrations]: registrations,
    run: (input) => provide(Effect.suspend(() => registrations.initial.run(input))),
    trajectory: provide(Effect.suspend(() => registrations.initial.trajectory)),
  };
};

export const registerEventPlugin =
  <Plugin extends EventPlugin.Any>(plugin: Plugin) =>
  <Extkits extends ExtensionKits.Any, R, E, Ext extends Extension = never>(
    self: Harness<Extkits, R, E, Ext>,
  ): Updated<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromEvent<EventPlugin.ProduceOf<Plugin>>]>,
    R | EventPlugin.RequirementOf<Plugin>,
    E | Effect.Error<Plugin>,
    Known<Ext> | Declared<EventPlugin.ProduceOf<Plugin>["exts"]>
  > =>
    update(self, { event: plugin }, plugin.produce.exts);

export const registerMetricPlugin =
  <Plugin extends MetricPlugin.Any>(plugin: Plugin) =>
  <Extkits extends ExtensionKits.Any, R, E, Ext extends Extension = never>(
    self: Harness<Extkits, R, E, Ext>,
  ): Updated<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromMetric<MetricPlugin.ProduceOf<Plugin>>]>,
    R | MetricPlugin.RequirementOf<Plugin>,
    E | Effect.Error<Plugin>,
    Known<Ext> | Declared<MetricPlugin.ProduceOf<Plugin>["exts"]>
  > =>
    update(self, { metric: plugin }, plugin.kit.produce.exts);

export const registerToolRegistry =
  <Registry extends AnyToolRegistry>(registry: Registry) =>
  <Extkits extends ExtensionKits.Any, R, E, Ext extends Extension = never>(
    self: Harness<Extkits, R, E, Ext>,
  ): Updated<
    Extkits,
    R | Effect.Services<Registry> | HandlerServices<Effect.Success<Registry>["tools"]>,
    E | Effect.Error<Registry>,
    Known<Ext> | DeclaredTools<Registry>
  > =>
    update(self, { registry }, registry.extensionKits.pipe(Iterable.flatMap((kit) => kit.exts)));

export const registerToolRuntime =
  <Expose extends Record<string, Tool.Any>, E1, R1>(
    runtime: ToolRuntime.ToolRuntime<string, string, Expose, E1, R1>,
  ) =>
  <Extkits extends ExtensionKits.Any, R, E, Ext extends Extension = never>(
    self: Harness<Extkits, R, E, Ext>,
  ): Updated<Extkits, R | R1 | HandlerServices<Expose>, E | E1, Known<Ext>> =>
    update(self, { runtime });
