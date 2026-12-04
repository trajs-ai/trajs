import * as EventExtkit from "#/EventExtkit.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Toolkit from "#/Toolkit.ts";

export interface Extkits<
  Toolkit extends Toolkit.Any,
  EventExtkit extends EventExtkit.Any = never,
  MetricExtkit extends MetricExtkit.Any = never,
> {
  toolkit: Toolkit;
  eventExtkit: EventExtkit;
  metricExtkit: MetricExtkit;
}

export type Any = Extkits<Toolkit.Any, EventExtkit.Any, MetricExtkit.Any>;

export type ToolkitOf<E> = E extends Extkits<infer Toolkit, any, any> ? Toolkit : never;

export type ToolOf<E, ToolName extends string> =
  E extends Extkits<infer Toolkit, any, any> ? Toolkit["tools"][ToolName] : never;

export type EventExtkitOf<E> = E extends Extkits<any, infer EventExtkit, any> ? EventExtkit : never;

export type EventExtOf<
  E,
  Tag extends keyof EventExtkitOf<E>["exts"],
> = EventExtkitOf<E>["exts"][Tag];

export type MetricExtkitOf<E> =
  E extends Extkits<any, any, infer MetricExtkit> ? MetricExtkit : never;

export type MetricExtOf<
  E,
  Tag extends keyof MetricExtkitOf<E>["exts"],
> = MetricExtkitOf<E>["exts"][Tag];

type ToolkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: ToolkitOf<Es[K]>;
};

type EventExtkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: EventExtkitOf<Es[K]>;
};

type MetricExtkitsOf<Es extends ReadonlyArray<Any>> = {
  [K in keyof Es]: MetricExtkitOf<Es[K]>;
};

export type Merge<Es extends ReadonlyArray<Any>> = Extkits<
  Toolkit.Toolkit<Toolkit.MergedTools<ToolkitsOf<Es>>>,
  EventExtkit.Merged<EventExtkitsOf<Es>>,
  MetricExtkit.Merged<MetricExtkitsOf<Es>>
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

  return {
    toolkit: Toolkit.merge(...toolkits),
    eventExtkit: EventExtkit.merge(...eventExtkits),
    metricExtkit: MetricExtkit.merge(...metricExtkits),
  };
};
