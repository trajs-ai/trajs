import * as EventPluginKit from "#/EventPluginKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";

export interface PluginKits<
  EventKit extends EventPluginKit.Any,
  MetricKit extends MetricPluginKit.Any,
> {
  event: EventKit;
  metric: MetricKit;
}

export type Any = PluginKits<EventPluginKit.Any, MetricPluginKit.Any>;

export type EventPluginKitOf<Kits> =
  Kits extends PluginKits<infer Kit extends EventPluginKit.Any, any> ? Kit : never;

export type MetricPluginKitOf<Kits> =
  Kits extends PluginKits<any, infer Kit extends MetricPluginKit.Any> ? Kit : never;

export type EventPluginsOf<Kits extends Any> = Kits["event"]["plugins"][number];

export type MetricPluginsOf<Kits extends Any> = Kits["metric"]["plugins"][number];

export type RequirementsOf<Kits extends Any> =
  | EventPluginKit.RequirementsOf<EventPluginsOf<Kits>>
  | MetricPluginKit.RequirementsOf<MetricPluginsOf<Kits>>;

export type ExtensionKitsOf<Kits extends Any> = ExtensionKits.ExtensionKits<
  ExtensionKits.Empty["tool"],
  Kits["event"]["produce"],
  Kits["metric"]["produce"],
  ExtensionKits.Empty["session"],
  ExtensionKits.Empty["response"]
>;

export const toExtensionKits = <Kits extends Any>(kits: Kits): ExtensionKitsOf<Kits> =>
  ExtensionKits.make({
    event: kits.event.produce,
    metric: kits.metric.produce,
  });

type EventKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: EventPluginKitOf<Kits[Index]>;
};

type MetricKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: MetricPluginKitOf<Kits[Index]>;
};

export type Merge<Kits extends ReadonlyArray<Any>> = PluginKits<
  ReturnType<typeof EventPluginKit.merge<EventKitsOf<Kits>>>,
  ReturnType<typeof MetricPluginKit.merge<MetricKitsOf<Kits>>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...pluginKits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, matching `EventKitsOf`.
  const eventKits = pluginKits.map((kit) => kit.event) as EventKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `MetricKitsOf`.
  const metricKits = pluginKits.map((kit) => kit.metric) as MetricKitsOf<Kits>;

  return {
    event: EventPluginKit.merge(...eventKits),
    metric: MetricPluginKit.merge(...metricKits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

export type FromEvent<Kit extends EventPluginKit.Any> = PluginKits<Kit, Empty["metric"]>;

export type FromMetric<Kit extends MetricPluginKit.Any> = PluginKits<Empty["event"], Kit>;

export const make = <
  EventKit extends EventPluginKit.Any = typeof EventPluginKit.empty,
  MetricKit extends MetricPluginKit.Any = typeof MetricPluginKit.empty,
>({
  event,
  metric,
}: {
  readonly event?: EventKit;
  readonly metric?: MetricKit;
} = {}): PluginKits<NoInfer<EventKit>, NoInfer<MetricKit>> =>
  // SAFETY: an omitted kit falls back to that kind's empty kit, matching the default type argument.
  ({
    event: event ?? EventPluginKit.empty,
    metric: metric ?? MetricPluginKit.empty,
  }) as PluginKits<NoInfer<EventKit>, NoInfer<MetricKit>>;
