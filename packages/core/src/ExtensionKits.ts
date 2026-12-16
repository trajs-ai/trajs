import { Layer } from "effect";

import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import type * as Toolkit from "#/Toolkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

export interface ExtensionKits<
  ToolExtkit extends ToolExtensionKit.Any,
  EventExtkit extends EventExtensionKit.Any = never,
  MetricExtkit extends MetricExtensionKit.Any = never,
  ExtraExtkit extends ExtraExtensionKit.Any = never,
> {
  tool: ToolExtkit;
  event: EventExtkit;
  metric: MetricExtkit;
  extra: ExtraExtkit;
}

export type Any = ExtensionKits<
  ToolExtensionKit.Any,
  EventExtensionKit.Any,
  MetricExtensionKit.Any,
  ExtraExtensionKit.Any
>;

export type ToolkitOf<Extkits extends Any> = Toolkit.Toolkit<
  ToolExtensionKit.Tools<Extkits["tool"]>
>;

export type EventExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, infer Kit extends EventExtensionKit.Any, any, any>
    ? Kit
    : never;

export type EventExtensionOf<
  Extkits,
  Tag extends EventExtensionKit.Tags<EventExtensionKitOf<Extkits>>,
> = EventExtensionKit.Extensions<EventExtensionKitOf<Extkits>>[Tag];

export type MetricExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, any, infer Kit extends MetricExtensionKit.Any, any>
    ? Kit
    : never;

export type MetricExtensionOf<
  Extkits,
  Tag extends MetricExtensionKit.Tags<MetricExtensionKitOf<Extkits>>,
> = MetricExtensionKit.Extensions<MetricExtensionKitOf<Extkits>>[Tag];

export type DecodingServices<Extkits extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<Extkits>
>["DecodingServices"];

export type EncodingServices<Extkits extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<Extkits>
>["EncodingServices"];

type ToolExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["tool"];
};

type EventExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: EventExtensionKitOf<Kits[Index]>;
};

type MetricExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: MetricExtensionKitOf<Kits[Index]>;
};

type ExtraExtensionKitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["extra"];
};

export type Merge<Kits extends ReadonlyArray<Any>> = ExtensionKits<
  ToolExtensionKit.Merged<ToolExtensionKitsOf<Kits>>,
  EventExtensionKit.Merged<EventExtensionKitsOf<Kits>>,
  MetricExtensionKit.Merged<MetricExtensionKitsOf<Kits>>,
  ExtraExtensionKit.Merged<ExtraExtensionKitsOf<Kits>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...extkits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, matching `ToolExtensionKitsOf`.
  const toolExtkits = extkits.map((extkit) => extkit.tool) as ToolExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `EventExtensionKitsOf`.
  const eventExtkits = extkits.map((extkit) => extkit.event) as EventExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `MetricExtensionKitsOf`.
  const metricExtkits = extkits.map((extkit) => extkit.metric) as MetricExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, matching `ExtraExtensionKitsOf`.
  const extraExtkits = extkits.map((extkit) => extkit.extra) as ExtraExtensionKitsOf<Kits>;

  return {
    tool: ToolExtensionKit.merge(...toolExtkits),
    event: EventExtensionKit.merge(...eventExtkits),
    metric: MetricExtensionKit.merge(...metricExtkits),
    extra: ExtraExtensionKit.merge(...extraExtkits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

export type Requirements<Extkits extends Any> =
  | ToolExtensionKit.Requirements<Extkits["tool"]>
  | EventExtensionKit.Requirements<Extkits["event"]>
  | MetricExtensionKit.Requirements<Extkits["metric"]>
  | ExtraExtensionKit.Requirements<Extkits["extra"]>;

export const toContext = <Extkits extends Any>(
  extkits: Extkits,
): Layer.Layer<Requirements<Extkits>> =>
  Layer.mergeAll(
    ToolExtensionKit.toContext(extkits.tool),
    EventExtensionKit.toContext(extkits.event),
    MetricExtensionKit.toContext(extkits.metric),
    ExtraExtensionKit.toContext(extkits.extra),
  );

export type FromTool<Kit extends ToolExtensionKit.Any> = ExtensionKits<
  Kit,
  Empty["event"],
  Empty["metric"],
  Empty["extra"]
>;

export type FromEvent<Kit extends EventExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Kit,
  Empty["metric"],
  Empty["extra"]
>;

export type FromMetric<Kit extends MetricExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Empty["event"],
  Kit,
  Empty["extra"]
>;

export type FromExtra<Kit extends ExtraExtensionKit.Any> = ExtensionKits<
  Empty["tool"],
  Empty["event"],
  Empty["metric"],
  Kit
>;

export const make = <
  ToolExtkit extends ToolExtensionKit.Any = ToolExtensionKit.Empty,
  EventExtkit extends EventExtensionKit.Any = EventExtensionKit.Empty,
  MetricExtkit extends MetricExtensionKit.Any = MetricExtensionKit.Empty,
  ExtraExtkit extends ExtraExtensionKit.Any = ExtraExtensionKit.Empty,
>({
  tool,
  event,
  metric,
  extra,
}: {
  readonly tool?: ToolExtkit;
  readonly event?: EventExtkit;
  readonly metric?: MetricExtkit;
  readonly extra?: ExtraExtkit;
} = {}): ExtensionKits<
  NoInfer<ToolExtkit>,
  NoInfer<EventExtkit>,
  NoInfer<MetricExtkit>,
  NoInfer<ExtraExtkit>
> =>
  // SAFETY: an omitted kit falls back to that kind's empty kit, matching the default type argument.
  ({
    tool: tool ?? ToolExtensionKit.empty,
    event: event ?? EventExtensionKit.empty,
    metric: metric ?? MetricExtensionKit.empty,
    extra: extra ?? ExtraExtensionKit.empty,
  }) as ExtensionKits<
    NoInfer<ToolExtkit>,
    NoInfer<EventExtkit>,
    NoInfer<MetricExtkit>,
    NoInfer<ExtraExtkit>
  >;
