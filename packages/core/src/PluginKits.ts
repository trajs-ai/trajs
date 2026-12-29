import * as EventPluginKit from "#/EventPluginKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";
import * as ResponsePluginKit from "#/ResponsePluginKit.ts";
import * as SessionPluginKit from "#/SessionPluginKit.ts";
import * as ToolPluginKit from "#/ToolPluginKit.ts";

export interface PluginKits<
  ToolKit extends ToolPluginKit.Any,
  EventKit extends EventPluginKit.Any,
  MetricKit extends MetricPluginKit.Any,
  SessionKit extends SessionPluginKit.Any = typeof SessionPluginKit.empty,
  ResponseKit extends ResponsePluginKit.Any = typeof ResponsePluginKit.empty,
> {
  tool: ToolKit;
  event: EventKit;
  metric: MetricKit;
  session: SessionKit;
  response: ResponseKit;
}

export type Any = PluginKits<
  ToolPluginKit.Any,
  EventPluginKit.Any,
  MetricPluginKit.Any,
  SessionPluginKit.Any,
  ResponsePluginKit.Any
>;

export type ToolPluginKitOf<Kits> =
  Kits extends PluginKits<infer Kit extends ToolPluginKit.Any, any, any, any, any> ? Kit : never;

export type EventPluginKitOf<Kits> =
  Kits extends PluginKits<any, infer Kit extends EventPluginKit.Any, any, any, any> ? Kit : never;

export type MetricPluginKitOf<Kits> =
  Kits extends PluginKits<any, any, infer Kit extends MetricPluginKit.Any, any, any> ? Kit : never;

export type SessionPluginKitOf<Kits> =
  Kits extends PluginKits<any, any, any, infer Kit extends SessionPluginKit.Any, any> ? Kit : never;

export type ResponsePluginKitOf<Kits> =
  Kits extends PluginKits<any, any, any, any, infer Kit extends ResponsePluginKit.Any>
    ? Kit
    : never;

export type ToolPluginsOf<Kits extends Any> = Kits["tool"]["plugins"][number];

export type EventPluginsOf<Kits extends Any> = Kits["event"]["plugins"][number];

export type MetricPluginsOf<Kits extends Any> = Kits["metric"]["plugins"][number];

export type SessionPluginsOf<Kits extends Any> = Kits["session"]["plugins"][number];

export type ResponsePluginsOf<Kits extends Any> = Kits["response"]["plugins"][number];

export type RequirementsOf<Kits extends Any> =
  | ToolPluginKit.RequirementsOf<ToolPluginsOf<Kits>>
  | EventPluginKit.RequirementsOf<EventPluginsOf<Kits>>
  | MetricPluginKit.RequirementsOf<MetricPluginsOf<Kits>>
  | SessionPluginKit.RequirementsOf<SessionPluginsOf<Kits>>
  | ResponsePluginKit.RequirementsOf<ResponsePluginsOf<Kits>>;

export type ExtensionKitsOf<Kits extends Any> = ExtensionKits.ExtensionKits<
  Kits["tool"]["produce"],
  Kits["event"]["produce"],
  Kits["metric"]["produce"],
  Kits["session"]["produce"],
  Kits["response"]["produce"]
>;

export const toExtensionKits = <Kits extends Any>(kits: Kits): ExtensionKitsOf<Kits> =>
  ExtensionKits.make({
    tool: kits.tool.produce,
    event: kits.event.produce,
    metric: kits.metric.produce,
    session: kits.session.produce,
    response: kits.response.produce,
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

type SessionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: SessionPluginKitOf<Kits[Index]>;
};

type ResponseKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: ResponsePluginKitOf<Kits[Index]>;
};

export type Merge<Kits extends ReadonlyArray<Any>> = PluginKits<
  ReturnType<typeof ToolPluginKit.merge<ToolKitsOf<Kits>>>,
  ReturnType<typeof EventPluginKit.merge<EventKitsOf<Kits>>>,
  ReturnType<typeof MetricPluginKit.merge<MetricKitsOf<Kits>>>,
  ReturnType<typeof SessionPluginKit.merge<SessionKitsOf<Kits>>>,
  ReturnType<typeof ResponsePluginKit.merge<ResponseKitsOf<Kits>>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...pluginKits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, matching `ToolKitsOf`.
  const toolKits = pluginKits.map((kit) => kit.tool) as ToolKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `EventKitsOf`.
  const eventKits = pluginKits.map((kit) => kit.event) as EventKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `MetricKitsOf`.
  const metricKits = pluginKits.map((kit) => kit.metric) as MetricKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `SessionKitsOf`.
  const sessionKits = pluginKits.map((kit) => kit.session) as SessionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `ResponseKitsOf`.
  const responseKits = pluginKits.map((kit) => kit.response) as ResponseKitsOf<Kits>;

  return {
    tool: ToolPluginKit.merge(...toolKits),
    event: EventPluginKit.merge(...eventKits),
    metric: MetricPluginKit.merge(...metricKits),
    session: SessionPluginKit.merge(...sessionKits),
    response: ResponsePluginKit.merge(...responseKits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

export type FromTool<Kit extends ToolPluginKit.Any> = PluginKits<
  Kit,
  Empty["event"],
  Empty["metric"],
  Empty["session"],
  Empty["response"]
>;

export type FromEvent<Kit extends EventPluginKit.Any> = PluginKits<
  Empty["tool"],
  Kit,
  Empty["metric"],
  Empty["session"],
  Empty["response"]
>;

export type FromMetric<Kit extends MetricPluginKit.Any> = PluginKits<
  Empty["tool"],
  Empty["event"],
  Kit,
  Empty["session"],
  Empty["response"]
>;

export type FromSession<Kit extends SessionPluginKit.Any> = PluginKits<
  Empty["tool"],
  Empty["event"],
  Empty["metric"],
  Kit,
  Empty["response"]
>;

export type FromResponse<Kit extends ResponsePluginKit.Any> = PluginKits<
  Empty["tool"],
  Empty["event"],
  Empty["metric"],
  Empty["session"],
  Kit
>;

export const make = <
  ToolKit extends ToolPluginKit.Any = typeof ToolPluginKit.empty,
  EventKit extends EventPluginKit.Any = typeof EventPluginKit.empty,
  MetricKit extends MetricPluginKit.Any = typeof MetricPluginKit.empty,
  SessionKit extends SessionPluginKit.Any = typeof SessionPluginKit.empty,
  ResponseKit extends ResponsePluginKit.Any = typeof ResponsePluginKit.empty,
>({
  tool,
  event,
  metric,
  session,
  response,
}: {
  readonly tool?: ToolKit;
  readonly event?: EventKit;
  readonly metric?: MetricKit;
  readonly session?: SessionKit;
  readonly response?: ResponseKit;
} = {}): PluginKits<
  NoInfer<ToolKit>,
  NoInfer<EventKit>,
  NoInfer<MetricKit>,
  NoInfer<SessionKit>,
  NoInfer<ResponseKit>
> =>
  // SAFETY: an omitted kit falls back to that kind's empty kit, matching the default type argument.
  ({
    tool: tool ?? ToolPluginKit.empty,
    event: event ?? EventPluginKit.empty,
    metric: metric ?? MetricPluginKit.empty,
    session: session ?? SessionPluginKit.empty,
    response: response ?? ResponsePluginKit.empty,
  }) as PluginKits<
    NoInfer<ToolKit>,
    NoInfer<EventKit>,
    NoInfer<MetricKit>,
    NoInfer<SessionKit>,
    NoInfer<ResponseKit>
  >;
