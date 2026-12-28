import { Context, Effect, Effectable, Layer, Sink, Stream } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type * as MetricExtension from "#/MetricExtension.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type { ProduceError } from "#/produce/ProduceError.ts";
import type * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

export const MetricPluginTypeId = "~trajs/core/MetricPlugin";

export type MetricResult<
  Produce extends MetricExtensionKit.Any,
  Tag extends MetricExtensionKit.Tags<Produce> = MetricExtensionKit.Tags<Produce>,
> = {
  [Key in Tag]: MetricExtension.Metric<MetricExtensionKit.ExtensionOfTag<Produce, Key>> &
    MetricExtension.MetricAttach;
}[Tag];

export type MetricError = ProduceError | TrajectoryError;

export type MetricProducer<Produce extends MetricExtensionKit.Any, R = never> = (
  stream: Trajectory.UnknownTrajectory<ProduceError>,
) => Stream.Stream<MetricResult<Produce>, MetricError, R>;

export type AnyMetricProducer = MetricProducer<MetricExtensionKit.Any>;

export type SessionMetricProducer<Produce extends MetricExtensionKit.Any, R = never> = (
  session: Session.UnknownSession<ProduceError>,
) => Stream.Stream<MetricResult<Produce>, MetricError, R>;

export type AnySessionMetricProducer = SessionMetricProducer<MetricExtensionKit.Any>;

type MetricProducerEffect<Produce extends MetricExtensionKit.Any, R = never> = Effect.Effect<
  MetricProducer<Produce, R>,
  MetricError,
  R
>;

type SessionMetricProducerEffect<Produce extends MetricExtensionKit.Any, R = never> = Effect.Effect<
  SessionMetricProducer<Produce, R>,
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
  MetricProducer<Produce, DependencyServices<Deps>>,
  never,
  Handler<Pkg, Id, Produce>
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
    MetricProducer<Produce, DependencyServices<Deps>>,
    never,
    Handler<Pkg, Id, Produce>
  > {
    const { handler } = this;

    return Effect.map(
      handler,
      (producer) => (stream: Trajectory.UnknownTrajectory<ProduceError>) =>
        producer.pipe(
          Effect.map((produce) => produce(stream)),
          Stream.unwrap,
        ),
    );
  }

  toHandlers(
    onProduce:
      | MetricProducer<Produce, DependencyServices<Deps>>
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
      | MetricProducer<Produce, DependencyServices<Deps>>
      | MetricProducerEffect<Produce, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Produce>> {
    return Layer.effectContext(this.toHandlers(onProduce));
  }

  toSessionLayer(
    onProduce:
      | SessionMetricProducer<Produce, DependencyServices<Deps>>
      | SessionMetricProducerEffect<Produce, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Produce>> {
    const toMetricProducer =
      (
        producer: SessionMetricProducer<Produce, DependencyServices<Deps>>,
      ): MetricProducer<Produce, DependencyServices<Deps>> =>
      (
        stream: Trajectory.UnknownTrajectory<ProduceError> & {
          readonly session?: Session.UnknownSession<ProduceError>;
        },
      ) => {
        if (stream.session === undefined)
          return Trajectory.sessionStreams(stream).pipe(
            Stream.flatMap(([, session]) => producer(session), { concurrency: "unbounded" }),
          );

        // A session starts with its first content part.
        return stream.session.pipe(
          Stream.peel(Sink.take<Session.SessionParts<ExtensionKits.Empty>>(1)),
          Effect.map(([head, tail]) =>
            head.length === 0
              ? Stream.empty
              : producer(Stream.fromArray(head).pipe(Stream.concat(tail))),
          ),
          Stream.unwrap,
        );
      };

    const handler: MetricProducerEffect<Produce, DependencyServices<Deps>> = Effect.isEffect(
      onProduce,
    )
      ? onProduce.pipe(Effect.map(toMetricProducer))
      : Effect.succeed(toMetricProducer(onProduce));

    return this.toLayer(handler);
  }
}

export interface Any extends MetricPlugin<any, any, any, any> {
  readonly packageName: string;
  readonly id: string;
  readonly produce: MetricExtensionKit.Any;
  readonly dependencies: Dependencies;
}

export type ProduceOf<Plugin extends Any> = Plugin["produce"];

export type RequirementOf<Plugin extends Any> = Plugin["handler"]["Identifier"];

export type DependenciesOf<Plugin extends Any> = DependencyServices<Plugin["dependencies"]>;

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

// SAFETY: overloads distinguish a `MetricExtensionKit` produced from an options object by its `exts`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: MetricExtensionKit.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "exts" in third) {
    return new MetricPlugin({
      packageName,
      id,
      produce: third,
      dependencies: options?.dependencies ?? [],
    });
  }

  return <Produce extends MetricExtensionKit.Any>(produce: Produce) =>
    new MetricPlugin({
      packageName,
      id,
      produce,
      dependencies: third?.dependencies ?? [],
    });
}) as Make;
