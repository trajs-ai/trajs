import * as EventExtkit from "#/EventExtkit.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Toolkit from "#/Toolkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

export interface Extkits<
  Toolkit extends Toolkit.Any,
  EventExtkit extends EventExtkit.Any = never,
  MetricExtkit extends MetricExtkit.Any = never,
  Extra extends ExtraExtkit.Any = never,
> {
  toolkit: Toolkit;
  eventExtkit: EventExtkit;
  metricExtkit: MetricExtkit;
  extraExtkit: Extra;
}

export type Any = Extkits<Toolkit.Any, EventExtkit.Any, MetricExtkit.Any, ExtraExtkit.Any>;

export type ToolkitOf<E> =
  E extends Extkits<infer T extends Toolkit.Any, any, any, any> ? T : never;

export type ToolOf<E, ToolName extends string> = ToolkitOf<E>["tools"][ToolName];

export type EventExtkitOf<E> =
  E extends Extkits<any, infer K extends EventExtkit.Any, any, any> ? K : never;

export type EventExtOf<
  E,
  Tag extends keyof EventExtkitOf<E>["exts"],
> = EventExtkitOf<E>["exts"][Tag];

export type MetricExtkitOf<E> =
  E extends Extkits<any, any, infer K extends MetricExtkit.Any, any> ? K : never;

export type MetricExtOf<
  E,
  Tag extends keyof MetricExtkitOf<E>["exts"],
> = MetricExtkitOf<E>["exts"][Tag];

// A trajectory part carries every kit's values, so its codec needs every service.
export type DecodingServices<E extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<E>
>["DecodingServices"];

export type EncodingServices<E extends Any> = ReturnType<
  typeof Trajectory.TrajectoryPart<E>
>["EncodingServices"];

type ToolkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: ToolkitOf<Es[K]>;
};

type EventExtkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: EventExtkitOf<Es[K]>;
};

type MetricExtkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: MetricExtkitOf<Es[K]>;
};

type ExtraExtkitsOf<Es extends ReadonlyArray<Any>> = {
  [I in keyof Es]: Es[I]["extraExtkit"];
};

export type Merge<Es extends ReadonlyArray<Any>> = Extkits<
  Toolkit.Toolkit<Toolkit.MergedTools<ToolkitsOf<Es>>>,
  EventExtkit.Merged<EventExtkitsOf<Es>>,
  MetricExtkit.Merged<MetricExtkitsOf<Es>>,
  ExtraExtkit.Merged<ExtraExtkitsOf<Es>>
>;

export const merge = <Es extends ReadonlyArray<Any>>(...extkits: Es): Merge<Es> => {
  // SAFETY: `map` keeps the order and length of `Es`, so the array holds one
  // toolkit per extkit, in the tuple positions `ToolkitsOf` names.
  const toolkits = extkits.map((extkit) => extkit.toolkit) as ToolkitsOf<Es>;

  // SAFETY: `map` keeps the order and length of `Es`, so the array holds one
  // event kit per extkit, in the tuple positions `EventExtkitsOf` names.
  const eventExtkits = extkits.map((extkit) => extkit.eventExtkit) as EventExtkitsOf<Es>;

  // SAFETY: `map` keeps the order and length of `Es`, so the array holds one
  // metric kit per extkit, in the tuple positions `MetricExtkitsOf` names.
  const metricExtkits = extkits.map((extkit) => extkit.metricExtkit) as MetricExtkitsOf<Es>;

  // SAFETY: `map` keeps the order and length of `Es`, so the array holds one
  // extra kit per extkit, in the tuple positions `ExtraExtkitsOf` names.
  const extraExtkits = extkits.map((extkit) => extkit.extraExtkit) as ExtraExtkitsOf<Es>;

  return {
    toolkit: Toolkit.merge(...toolkits),
    eventExtkit: EventExtkit.merge(...eventExtkits),
    metricExtkit: MetricExtkit.merge(...metricExtkits),
    extraExtkit: ExtraExtkit.merge(...extraExtkits),
  };
};
