import { Context } from "effect";

import * as EventExtension from "#/EventExtension.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtraExtension from "#/ExtraExtension.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Internal from "#/internal/extension.ts";
import * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as ToolExtension from "#/ToolExtension.ts";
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
): Context.Context<Requirements<Extkits>> => {
  return Context.mergeAll(
    ToolExtensionKit.toContext(extkits.tool),
    EventExtensionKit.toContext(extkits.event),
    MetricExtensionKit.toContext(extkits.metric),
    ExtraExtensionKit.toContext(extkits.extra),
  );
};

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

export type Service =
  | EventExtension.Service<any, any, any>
  | ExtraExtension.Service<any, any, any, any>
  | MetricExtension.Service<any, any, any, any>
  | ToolExtension.Service<any, any, any, any, any, any>;

type ExtensionOf<Service> = Service extends Context.Key<any, infer Ext> ? Ext : never;

type KitOfExtension<Ext> = Ext extends EventExtension.Any
  ? FromEvent<ReturnType<typeof EventExtensionKit.make<[Ext]>>>
  : Ext extends MetricExtension.Any
    ? FromMetric<ReturnType<typeof MetricExtensionKit.make<[Ext]>>>
    : Ext extends ToolExtension.Any
      ? FromTool<ReturnType<typeof ToolExtensionKit.make<[Ext]>>>
      : Ext extends ExtraExtension.Any
        ? FromExtra<ReturnType<typeof ExtraExtensionKit.make<[Ext]>>>
        : never;

type KitsOfServices<Services extends ReadonlyArray<Service>> = {
  [Index in keyof Services]: KitOfExtension<ExtensionOf<Services[Index]>>;
};

export type KitsOf<Services extends ReadonlyArray<Service>> = Merge<KitsOfServices<Services>>;

export const fromServices = <const Services extends ReadonlyArray<Service>>(
  ...services: Services
): KitsOf<Services> => {
  const tool: Array<ToolExtension.Any> = [];
  const event: Array<EventExtension.Any> = [];
  const metric: Array<MetricExtension.Any> = [];
  const extra: Array<ExtraExtension.Any> = [];

  for (const service of services) {
    const ext = Internal.extensionOf(service);

    if (ext instanceof ToolExtension.ToolExtension) tool.push(ext);
    else if (ext instanceof EventExtension.EventExtension) event.push(ext);
    else if (ext instanceof MetricExtension.MetricExtension) metric.push(ext);
    else if (ext instanceof ExtraExtension.ExtraExtension) extra.push(ext);
  }

  const extkits = merge({
    tool: ToolExtensionKit.make(...tool),
    event: EventExtensionKit.make(...event),
    metric: MetricExtensionKit.make(...metric),
    extra: ExtraExtensionKit.make(...extra),
  });

  // SAFETY: each service maps to one extension of its kind, as `KitsOf` assumes.
  return extkits as any;
};
