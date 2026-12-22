import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as ResponseExtensionKit from "#/ResponseExtensionKit.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import type * as Trajectory from "#/Trajectory.ts";

export interface ExtensionKits<
  ToolExtkit extends ToolExtensionKit.Any,
  EventExtkit extends EventExtensionKit.Any = never,
  MetricExtkit extends MetricExtensionKit.Any = never,
  SessionExtkit extends SessionExtensionKit.Any = never,
  ResponseExtkit extends ResponseExtensionKit.Any = never,
> {
  tool: ToolExtkit;
  event: EventExtkit;
  metric: MetricExtkit;
  session: SessionExtkit;
  response: ResponseExtkit;
}

export type Any = ExtensionKits<
  ToolExtensionKit.Any,
  EventExtensionKit.Any,
  MetricExtensionKit.Any,
  SessionExtensionKit.Any,
  ResponseExtensionKit.Any
>;

export type EventExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, infer Kit extends EventExtensionKit.Any, any> ? Kit : never;

export type EventExtensionOf<
  Extkits,
  Tag extends EventExtensionKit.Tags<EventExtensionKitOf<Extkits>>,
> = EventExtensionKit.Extensions<EventExtensionKitOf<Extkits>>[Tag];

export type MetricExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, any, infer Kit extends MetricExtensionKit.Any> ? Kit : never;

export type MetricExtensionOf<
  Extkits,
  Tag extends MetricExtensionKit.Tags<MetricExtensionKitOf<Extkits>>,
> = MetricExtensionKit.Extensions<MetricExtensionKitOf<Extkits>>[Tag];

export type SessionExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, any, any, infer Kit extends SessionExtensionKit.Any, any>
    ? Kit
    : never;

export type DecodingServices<Extkits extends Any> = Trajectory.TrajectoryDecodingServices<Extkits>;

export type EncodingServices<Extkits extends Any> = Trajectory.TrajectoryEncodingServices<Extkits>;

type ToolExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["tool"];
};

type EventExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: EventExtensionKitOf<Kits[Index]>;
};

type MetricExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: MetricExtensionKitOf<Kits[Index]>;
};

type SessionExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: SessionExtensionKitOf<Kits[Index]>;
};

type ResponseExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, any, any, any, infer Kit extends ResponseExtensionKit.Any>
    ? Kit
    : never;

type ResponseExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: ResponseExtensionKitOf<Kits[Index]>;
};

export type Merge<Kits extends ReadonlyArray<Any>> = ExtensionKits<
  ToolExtensionKit.Merged<ToolExtensionKitsOf<Kits>>,
  EventExtensionKit.Merged<EventExtensionKitsOf<Kits>>,
  MetricExtensionKit.Merged<MetricExtensionKitsOf<Kits>>,
  SessionExtensionKit.Merged<SessionExtensionKitsOf<Kits>>,
  ResponseExtensionKit.Merged<ResponseExtensionKitsOf<Kits>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...extkits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, matching `ToolExtensionKitsOf`.
  const toolExtkits = extkits.map((extkit) => extkit.tool) as ToolExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `EventExtensionKitsOf`.
  const eventExtkits = extkits.map((extkit) => extkit.event) as EventExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `MetricExtensionKitsOf`.
  const metricExtkits = extkits.map((extkit) => extkit.metric) as MetricExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `SessionExtensionKitsOf`.
  const sessionExtkits = extkits.map((extkit) => extkit.session) as SessionExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `ResponseExtensionKitsOf`.
  const responseExtkits = extkits.map((extkit) => extkit.response) as ResponseExtensionKitsOf<Kits>;

  return {
    tool: ToolExtensionKit.merge(...toolExtkits),
    event: EventExtensionKit.merge(...eventExtkits),
    metric: MetricExtensionKit.merge(...metricExtkits),
    session: SessionExtensionKit.merge(...sessionExtkits),
    response: ResponseExtensionKit.merge(...responseExtkits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

export type FromTool<Kit extends ToolExtensionKit.Any> = ExtensionKits<
  Kit,
  Empty["event"],
  Empty["metric"],
  Empty["session"],
  Empty["response"]
>;

export type FromEvent<Kit extends EventExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Kit,
  Empty["metric"],
  Empty["session"],
  Empty["response"]
>;

export type FromMetric<Kit extends MetricExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Empty["event"],
  Kit,
  Empty["session"],
  Empty["response"]
>;

export type FromSession<Kit extends SessionExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Empty["event"],
  Empty["metric"],
  Kit,
  Empty["response"]
>;

export const make = <
  ToolExtkit extends ToolExtensionKit.Any = ToolExtensionKit.Empty,
  EventExtkit extends EventExtensionKit.Any = EventExtensionKit.Empty,
  MetricExtkit extends MetricExtensionKit.Any = MetricExtensionKit.Empty,
  SessionExtkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty,
  ResponseExtkit extends ResponseExtensionKit.Any = ResponseExtensionKit.Empty,
>({
  tool,
  event,
  metric,
  session,
  response,
}: {
  readonly tool?: ToolExtkit;
  readonly event?: EventExtkit;
  readonly metric?: MetricExtkit;
  readonly session?: SessionExtkit;
  readonly response?: ResponseExtkit;
} = {}): ExtensionKits<
  NoInfer<ToolExtkit>,
  NoInfer<EventExtkit>,
  NoInfer<MetricExtkit>,
  NoInfer<SessionExtkit>,
  NoInfer<ResponseExtkit>
> =>
  // SAFETY: an omitted kit falls back to that kind's empty kit, matching the default type argument.
  ({
    tool: tool ?? ToolExtensionKit.empty,
    event: event ?? EventExtensionKit.empty,
    metric: metric ?? MetricExtensionKit.empty,
    session: session ?? SessionExtensionKit.empty,
    response: response ?? ResponseExtensionKit.empty,
  }) as ExtensionKits<
    NoInfer<ToolExtkit>,
    NoInfer<EventExtkit>,
    NoInfer<MetricExtkit>,
    NoInfer<SessionExtkit>,
    NoInfer<ResponseExtkit>
  >;
