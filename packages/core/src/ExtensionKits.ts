import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Toolkit from "#/Toolkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

export interface ExtensionKits<
  Toolkit extends Toolkit.Any,
  EventExtkit extends EventExtensionKit.Any = never,
  MetricExtkit extends MetricExtensionKit.Any = never,
  ExtraExtkit extends ExtraExtensionKit.Any = never,
> {
  toolkit: Toolkit;
  event: EventExtkit;
  metric: MetricExtkit;
  extra: ExtraExtkit;
}

export type Any = ExtensionKits<
  Toolkit.Any,
  EventExtensionKit.Any,
  MetricExtensionKit.Any,
  ExtraExtensionKit.Any
>;

export type ToolkitOf<Extkits> =
  Extkits extends ExtensionKits<infer Toolkit extends Toolkit.Any, any, any, any> ? Toolkit : never;

export type ToolOf<Extkits, ToolName extends string> = ToolkitOf<Extkits>["tools"][ToolName];

export type EventExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, infer Kit extends EventExtensionKit.Any, any, any>
    ? Kit
    : never;

export type EventExtensionOf<
  Extkits,
  Tag extends keyof EventExtensionKitOf<Extkits>["exts"],
> = EventExtensionKitOf<Extkits>["exts"][Tag];

export type MetricExtensionKitOf<Extkits> =
  Extkits extends ExtensionKits<any, any, infer Kit extends MetricExtensionKit.Any, any>
    ? Kit
    : never;

export type MetricExtensionOf<
  Extkits,
  Tag extends keyof MetricExtensionKitOf<Extkits>["exts"],
> = MetricExtensionKitOf<Extkits>["exts"][Tag];

// A trajectory part carries every kit's values, so its codec needs every service.
export type DecodingServices<Extkits extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<Extkits>
>["DecodingServices"];

export type EncodingServices<Extkits extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<Extkits>
>["EncodingServices"];

type ToolkitsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: ToolkitOf<Kits[Index]>;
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
  Toolkit.Toolkit<Toolkit.MergedTools<ToolkitsOf<Kits>>>,
  EventExtensionKit.Merged<EventExtensionKitsOf<Kits>>,
  MetricExtensionKit.Merged<MetricExtensionKitsOf<Kits>>,
  ExtraExtensionKit.Merged<ExtraExtensionKitsOf<Kits>>
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...extkits: Kits): Merge<Kits> => {
  // SAFETY: `map` keeps the order and length of `Kits`, so the array holds one
  // toolkit per extkit, in the tuple positions `ToolkitsOf` names.
  const toolkits = extkits.map((extkit) => extkit.toolkit) as ToolkitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, so the array holds one
  // event kit per extkit, in the tuple positions `EventExtensionKitsOf` names.
  const eventExtkits = extkits.map((extkit) => extkit.event) as EventExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, so the array holds one
  // metric kit per extkit, in the tuple positions `MetricExtensionKitsOf` names.
  const metricExtkits = extkits.map((extkit) => extkit.metric) as MetricExtensionKitsOf<Kits>;

  // SAFETY: `map` keeps the order and length of `Kits`, so the array holds one
  // extra kit per extkit, in the tuple positions `ExtraExtensionKitsOf` names.
  const extraExtkits = extkits.map((extkit) => extkit.extra) as ExtraExtensionKitsOf<Kits>;

  return {
    toolkit: Toolkit.merge(...toolkits),
    event: EventExtensionKit.merge(...eventExtkits),
    metric: MetricExtensionKit.merge(...metricExtkits),
    extra: ExtraExtensionKit.merge(...extraExtkits),
  };
};

export const empty = merge();

export type Empty = typeof empty;

// An `ExtensionKits` type built from one kit, the other fields empty.
export type FromToolkit<Kit extends Toolkit.Any> = ExtensionKits<
  Kit,
  Empty["event"],
  Empty["metric"],
  Empty["extra"]
>;

export type FromEvent<Kit extends EventExtensionKit.Any> = ExtensionKits<
  Empty["toolkit"],
  Kit,
  Empty["metric"],
  Empty["extra"]
>;

export type FromMetric<Kit extends MetricExtensionKit.Any> = ExtensionKits<
  Empty["toolkit"],
  Empty["event"],
  Kit,
  Empty["extra"]
>;

export type FromExtra<Kit extends ExtraExtensionKit.Any> = ExtensionKits<
  Empty["toolkit"],
  Empty["event"],
  Empty["metric"],
  Kit
>;
