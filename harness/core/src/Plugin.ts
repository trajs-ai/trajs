import { ExtensionKits, type Session, type SessionFile } from "@trajs/core";
import type * as MetricProducer from "@trajs/core/produce/MetricProducer";
import * as MetricProducerKit from "@trajs/core/produce/MetricProducerKit";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const PluginTypeId = "~trajs/harness/Plugin";

// A session part carries the values of the kits its reader declares, so a plugin
// reads the session through what it consumes and what it produces.
type Extkits<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = ExtensionKits.Merge<[Consume, Produce]>;

// A toolkit only runs once its handlers are provided, so producing through a kit
// declares them as a requirement the same way the toolkit itself does.
type ToolkitHandlers<Extkits extends ExtensionKits.Any> = Effect.Services<Extkits["toolkit"]>;

// A plugin handles one session, answering with the parts of its produce kit. A
// tool call needs the toolkit's handlers, so the author's handler states them and
// the one yielding a plugin gives back needs nothing.
export type OnResponse<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<Extkits<Consume, Produce>>,
  turn: ReadonlyArray<Session.SessionParts<Extkits<Consume, Produce>>>,
) => Effect.Effect<ReadonlyArray<Session.SessionParts<Produce>>, PluginError, R>;

// A harness runs both what answers a turn and what measures it, so yielding a
// plugin answers with the pair.
type PluginHandlers<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = Readonly<{
  readonly onResponse: OnResponse<Consume, Produce>;
  readonly mapMetric: MetricProducer.MetricProducer<Extkits<Consume, Produce>, Produce>;
}>;

// A plugin holds the handler its author wrote, and yields it with the toolkit's
// handlers and its metrics' producers bound, so the requirements of building it
// are the requirements of yielding it.
export class Plugin<
  Pkg extends string,
  Id extends string,
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> extends Effectable.Class<
  PluginHandlers<Consume, Produce>,
  PluginError,
  R | ToolkitHandlers<Produce> | MetricProducerKit.ProducersFor<Produce>
> {
  readonly [PluginTypeId]: typeof PluginTypeId = PluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly consume: Consume;
  readonly produce: Produce;
  readonly onResponse: Effect.Effect<
    OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
    PluginError,
    R
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly consume: Consume;
    readonly produce: Produce;
    readonly onResponse: Effect.Effect<
      OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
      PluginError,
      R
    >;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.consume = options.consume;
    this.produce = options.produce;
    this.onResponse = options.onResponse;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    PluginHandlers<Consume, Produce>,
    PluginError,
    R | ToolkitHandlers<Produce> | MetricProducerKit.ProducersFor<Produce>
  > {
    const { onResponse } = this;

    return Effect.all([
      onResponse,
      Effect.context<ToolkitHandlers<Produce>>(),
      MetricProducerKit.make(
        ExtensionKits.merge(this.consume, this.produce),
        this.produce,
      ).asEffect(),
      Effect.context<MetricProducerKit.ProducersFor<Produce>>(),
    ]).pipe(
      // The toolkit's handlers and the producers of the declared metrics are
      // bound here, so a tool call or a metric needs nothing once the plugin is
      // yielded.
      Effect.map(([handler, handlers, producer, producers]): PluginHandlers<Consume, Produce> => ({
        onResponse: (session, turn) => handler(session, turn).pipe(Effect.provideContext(handlers)),
        mapMetric: (source) => Stream.provideContext(producer(source), producers),
      })),
    );
  }
}

export type Any = Plugin<string, string, any, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  consume: Consume,
  produce: Produce,
  options: {
    readonly onResponse: Effect.Effect<
      OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
      PluginError,
      RHandler
    >;
  },
): Plugin<Pkg, Id, Consume, Produce, RHandler> =>
  new Plugin<Pkg, Id, Consume, Produce, RHandler>({
    packageName,
    id,
    consume,
    produce,
    ...options,
  });
