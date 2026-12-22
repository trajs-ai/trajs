import {
  Trajectory,
  type ExtensionKits,
  type MetricExtension,
  type MetricExtensionKit,
  type ProduceError,
  type Session,
  type TrajectoryError,
} from "@trajs/core";
import { Context, Effect, Effectable, Layer, Stream } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";

export const MetricPluginTypeId = "~trajs/harness/MetricPlugin";

type MetricOf<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? MetricExtension.Metric<Ext>
  : never;

export type MetricResult<
  Produce extends MetricExtensionKit.Any,
  Tag extends MetricExtensionKit.Tags<Produce> = MetricExtensionKit.Tags<Produce>,
> = {
  [Key in Tag]: MetricOf<MetricExtensionKit.ExtensionOfTag<Produce, Key>> &
    MetricExtension.MetricAttach;
}[Tag];

export type MetricError = ProduceError | TrajectoryError;

export type MetricProducer<
  Produce extends MetricExtensionKit.Any,
  Result = MetricResult<Produce>,
  R = never,
> = (stream: Trajectory.UnknownTrajectory<ProduceError>) => Stream.Stream<Result, MetricError, R>;

export type AnyMetricProducer = MetricProducer<MetricExtensionKit.Any>;

export type SessionProducer<
  Produce extends MetricExtensionKit.Any,
  Result = MetricResult<Produce>,
  R = never,
> = (
  session: Session.Session<ExtensionKits.Empty, MetricError>,
) => Stream.Stream<Result, MetricError, R>;

type MetricProducerEffect<Produce extends MetricExtensionKit.Any, R = never> = Effect.Effect<
  MetricProducer<Produce, MetricResult<Produce>, R>,
  MetricError,
  R
>;

type SessionProducerEffect<Produce extends MetricExtensionKit.Any, R = never> = Effect.Effect<
  SessionProducer<Produce, MetricResult<Produce>, R>,
  MetricError,
  R
>;

export interface Handler<
  Pkg extends string,
  Id extends string,
  Produce extends MetricExtensionKit.Any,
> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
}

export class MetricPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends MetricExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  MetricProducer<Produce>,
  MetricError,
  Handler<Pkg, Id, Produce> | DependencyServices<Deps>
> {
  readonly [MetricPluginTypeId]: typeof MetricPluginTypeId = MetricPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Produce>,
    MetricProducerEffect<Produce, DependencyServices<Deps>>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly dependencies: Deps;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.dependencies = options.dependencies;
    this.handler = Context.Service<
      Handler<Pkg, Id, Produce>,
      MetricProducerEffect<Produce, DependencyServices<Deps>>
    >(`${MetricPluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    MetricProducer<Produce>,
    MetricError,
    Handler<Pkg, Id, Produce> | DependencyServices<Deps>
  > {
    const { handler } = this;

    return handler.pipe(
      Effect.flatMap((producer) =>
        Effect.all([producer, Effect.context<DependencyServices<Deps>>()]),
      ),
      Effect.map(
        ([producer, context]) =>
          (stream: Trajectory.UnknownTrajectory<ProduceError>) =>
            Stream.provideContext(producer(stream), context),
      ),
    );
  }

  toHandlers(
    onProduce:
      | MetricProducer<Produce, MetricResult<Produce>, DependencyServices<Deps>>
      | MetricProducerEffect<Produce, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Produce>>> {
    const { handler } = this;

    const effect: MetricProducerEffect<Produce, DependencyServices<Deps>> = Effect.isEffect(
      onProduce,
    )
      ? onProduce
      : Effect.succeed(onProduce);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onProduce:
      | MetricProducer<Produce, MetricResult<Produce>, DependencyServices<Deps>>
      | MetricProducerEffect<Produce, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Produce>> {
    return Layer.effectContext(this.toHandlers(onProduce));
  }

  toSessionLayer(
    onProduce:
      | SessionProducer<Produce, MetricResult<Produce>, DependencyServices<Deps>>
      | SessionProducerEffect<Produce, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Produce>> {
    const toMetricProducer =
      (
        producer: SessionProducer<Produce, MetricResult<Produce>, DependencyServices<Deps>>,
      ): MetricProducer<Produce, MetricResult<Produce>, DependencyServices<Deps>> =>
      (stream) =>
        Trajectory.sessionStreams(stream).pipe(
          Stream.flatMap(([, session]) => producer(session), { concurrency: "unbounded" }),
        );

    const handler: MetricProducerEffect<Produce, DependencyServices<Deps>> = Effect.isEffect(
      onProduce,
    )
      ? onProduce.pipe(Effect.map(toMetricProducer))
      : Effect.succeed(toMetricProducer(onProduce));

    return this.toLayer(handler);
  }
}

export type Any = MetricPlugin<string, string, MetricExtensionKit.Any, any>;

export type ProduceOf<Plugin> =
  Plugin extends MetricPlugin<any, any, infer Produce extends MetricExtensionKit.Any, any>
    ? Produce
    : never;

export type RequirementOf<Plugin> =
  Plugin extends MetricPlugin<infer Pkg, infer Id, infer Produce, infer Deps extends Dependencies>
    ? Handler<Pkg, Id, Produce> | DependencyServices<Deps>
    : never;

export type ProducerOf<Plugin> = MetricProducer<ProduceOf<Plugin>>;

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Produce extends MetricExtensionKit.Any,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    produce: Produce,
    options?: { readonly dependencies?: Deps },
  ): MetricPlugin<Pkg, Id, Produce, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: { readonly dependencies?: Deps },
  ): <Produce extends MetricExtensionKit.Any>(
    produce: Produce,
  ) => MetricPlugin<Pkg, Id, Produce, Deps>;
};

const makePlugin = <
  const Pkg extends string,
  const Id extends string,
  Produce extends MetricExtensionKit.Any,
  const Deps extends Dependencies = readonly [],
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: { readonly dependencies?: Deps } = {},
): MetricPlugin<Pkg, Id, Produce, Deps> => {
  const dependencies = options.dependencies ?? [];

  // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
  return new MetricPlugin({
    packageName,
    id,
    produce,
    dependencies: dependencies as Deps,
  });
};

// SAFETY: overloads distinguish a `MetricExtensionKit` produced from an options object by its `exts`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: MetricExtensionKit.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "exts" in third) {
    return makePlugin(packageName, id, third, options);
  }

  return <Produce extends MetricExtensionKit.Any>(produce: Produce) =>
    makePlugin(packageName, id, produce, third);
}) as Make;
