import * as EventPluginKit from "#/EventPluginKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";
import * as ToolPluginKit from "#/ToolPluginKit.ts";

export interface PluginKits<
  ToolKit extends ToolPluginKit.Any,
  EventKit extends EventPluginKit.Any,
  MetricKit extends MetricPluginKit.Any,
> {
  tool: ToolKit;
  event: EventKit;
  metric: MetricKit;
}

export type Any = PluginKits<ToolPluginKit.Any, EventPluginKit.Any, MetricPluginKit.Any>;

export type ToolPluginKitOf<Kits> =
  Kits extends PluginKits<infer Kit extends ToolPluginKit.Any, any, any> ? Kit : never;

export type EventPluginKitOf<Kits> =
  Kits extends PluginKits<any, infer Kit extends EventPluginKit.Any, any> ? Kit : never;

export type MetricPluginKitOf<Kits> =
  Kits extends PluginKits<any, any, infer Kit extends MetricPluginKit.Any> ? Kit : never;

export type ToolPluginsOf<Kits extends Any> = Kits["tool"]["plugins"][number];

export type EventPluginsOf<Kits extends Any> = Kits["event"]["plugins"][number];

export type MetricPluginsOf<Kits extends Any> = Kits["metric"]["plugins"][number];

export type RequirementsOf<Kits extends Any> =
  | ToolPluginKit.RequirementsOf<ToolPluginsOf<Kits>>
  | EventPluginKit.RequirementsOf<EventPluginsOf<Kits>>
  | MetricPluginKit.RequirementsOf<MetricPluginsOf<Kits>>;

export type ExtensionKitsOf<Kits extends Any> = ExtensionKits.ExtensionKits<
  Kits["tool"]["produce"],
  Kits["event"]["produce"],
  Kits["metric"]["produce"],
  ExtensionKits.Empty["session"],
  ExtensionKits.Empty["response"]
>;

export const toExtensionKits = <Kits extends Any>(kits: Kits): ExtensionKitsOf<Kits> =>
  ExtensionKits.make({
    tool: kits.tool.produce,
    event: kits.event.produce,
    metric: kits.metric.produce,
  });

type ToolKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: ToolPluginKitOf<Kits[Index]>;
};

type EventKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: EventPluginKitOf<Kits[Index]>;
};

type MetricKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: MetricPluginKitOf<Kits[Index]>;
};

export type Merge<Kits extends ReadonlyArray<Any>> = PluginKits<
  ReturnType<typeof ToolPluginKit.merge<ToolKitsOf<Kits>>>,
  ReturnType<typeof EventPluginKit.merge<EventKitsOf<Kits>>>,
  ReturnType<typeof MetricPluginKit.merge<MetricKitsOf<Kits>>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...pluginKits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, matching `ToolKitsOf`.
  const toolKits = pluginKits.map((kit) => kit.tool) as ToolKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `EventKitsOf`.
  const eventKits = pluginKits.map((kit) => kit.event) as EventKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `MetricKitsOf`.
  const metricKits = pluginKits.map((kit) => kit.metric) as MetricKitsOf<Kits>;

  return {
    tool: ToolPluginKit.merge(...toolKits),
    event: EventPluginKit.merge(...eventKits),
    metric: MetricPluginKit.merge(...metricKits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

export type FromTool<Kit extends ToolPluginKit.Any> = PluginKits<
  Kit,
  Empty["event"],
  Empty["metric"]
>;

export type FromEvent<Kit extends EventPluginKit.Any> = PluginKits<
  Empty["tool"],
  Kit,
  Empty["metric"]
>;

export type FromMetric<Kit extends MetricPluginKit.Any> = PluginKits<
  Empty["tool"],
  Empty["event"],
  Kit
>;

export const make = <
  ToolKit extends ToolPluginKit.Any = typeof ToolPluginKit.empty,
  EventKit extends EventPluginKit.Any = typeof EventPluginKit.empty,
  MetricKit extends MetricPluginKit.Any = typeof MetricPluginKit.empty,
>({
  tool,
  event,
  metric,
}: {
  readonly tool?: ToolKit;
  readonly event?: EventKit;
  readonly metric?: MetricKit;
} = {}): PluginKits<NoInfer<ToolKit>, NoInfer<EventKit>, NoInfer<MetricKit>> =>
  // SAFETY: an omitted kit falls back to that kind's empty kit, matching the default type argument.
  ({
    tool: tool ?? ToolPluginKit.empty,
    event: event ?? EventPluginKit.empty,
    metric: metric ?? MetricPluginKit.empty,
  }) as PluginKits<NoInfer<ToolKit>, NoInfer<EventKit>, NoInfer<MetricKit>>;
