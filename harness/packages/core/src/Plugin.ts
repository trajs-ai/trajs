import { ExtensionKits, type Session, type SessionFile } from "@trajs/core";
import { type MetricProducer, MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const PluginTypeId = "~trajs/harness/Plugin";

type Extkits<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = ExtensionKits.Merge<[Consume, Produce]>;

type ToolkitHandlers<Extkits extends ExtensionKits.Any> = Effect.Services<Extkits["toolkit"]>;

export type OnResponse<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<Consume>,
) => Effect.Effect<ReadonlyArray<Session.SessionParts<Produce>>, PluginError, R>;

// An author writes the handler as an effect, because a tool call inside it needs
// the toolkit's handlers, which yielding the plugin provides.
type OnResponseEffect<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> = Effect.Effect<
  OnResponse<Extkits<Consume, Produce>, Produce, ToolkitHandlers<Produce>>,
  PluginError,
  R
>;

type PluginHandlers<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = Readonly<{
  readonly onResponse: OnResponse<Extkits<Consume, Produce>, Produce>;
  readonly mapMetric: MetricProducer.MetricProducer<Extkits<Consume, Produce>, Produce>;
}>;

export class Plugin<
  Pkg extends string,
  Id extends string,
  Produce extends ExtensionKits.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  R = never,
> extends Effectable.Class<
  PluginHandlers<Consume, Produce>,
  PluginError,
  R | ToolkitHandlers<Produce> | MetricProducerKit.ProducersFor<Produce>
> {
  readonly [PluginTypeId]: typeof PluginTypeId = PluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly consume: Consume;
  readonly onResponse: OnResponseEffect<Consume, Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly consume: Consume;
    readonly onResponse: OnResponseEffect<Consume, Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.consume = options.consume;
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
      // The toolkit's handlers and the metric producers are bound here, so a
      // yielded plugin needs nothing.
      Effect.map(([handler, handlers, producer, producers]): PluginHandlers<Consume, Produce> => ({
        onResponse: (session) => handler(session).pipe(Effect.provideContext(handlers)),
        mapMetric: (source) => Stream.provideContext(producer(source), producers),
      })),
    );
  }
}

export type Any = Plugin<string, string, any, any, any>;

export function make<
  const Pkg extends string,
  const Id extends string,
  Produce extends ExtensionKits.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly consume?: Consume;
    readonly onResponse: OnResponseEffect<Consume, Produce, RHandler>;
  },
): Plugin<Pkg, Id, Produce, Consume, RHandler>;
// An omitted consume kit merges no key, so the implementation reads the handler
// over whichever kit it is given and lets the empty kit stand in.
export function make<Pkg extends string, Id extends string, RHandler = never>(
  packageName: Pkg,
  id: Id,
  produce: ExtensionKits.Any,
  options: {
    readonly consume?: ExtensionKits.Any;
    readonly onResponse: Effect.Effect<any, PluginError, RHandler>;
  },
): Plugin<Pkg, Id, any, any, RHandler> {
  return new Plugin({
    packageName,
    id,
    produce,
    consume: options.consume ?? ExtensionKits.empty,
    onResponse: options.onResponse,
  });
}
