import {
  type Extkits,
  type MetricExtkit,
  type ProduceError,
  type Trajectory,
  type TrajectoryError,
  type TrajectoryFile,
} from "@trajs/core";
import { type MetricProducer, MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export type OnResponse<Extkits extends Extkits.Any> = (
  trajectory: TrajectoryFile.TrajectoryFile<Extkits>,
  turn: Trajectory.TrajectoryArray<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError>;

type ExtOf<
  E extends Extkits.Any,
  Tag extends MetricExtkit.Tags<E["metricExtkit"]>,
> = MetricExtkit.Exts<E["metricExtkit"]>[Tag];

// A kit's producers keep their requirement until the context is provided, so the
// kit this returns runs without one.
const provideKit = <Extkits extends Extkits.Any, R>(
  kit: MetricProducerKit.MetricProducerKit<Extkits, R>,
): Effect.Effect<MetricProducerKit.MetricProducerKit<Extkits, never>, never, R> => {
  const { extkits, registrations, sessionRegistrations } = kit;

  return Effect.gen(function* () {
    const context = yield* Effect.context<R>();

    return new MetricProducerKit.MetricProducerKit<Extkits, never>({
      extkits,
      registrations: registrations.map(({ tag, metadata, producer }) => ({
        tag,
        metadata,
        producer: (source) => Stream.provideContext(producer(source), context),
      })),
      sessionRegistrations: sessionRegistrations.map(({ tag, metadata, producer }) => ({
        tag,
        metadata,
        producer: (source) => Stream.provideContext(producer(source), context),
      })),
    });
  });
};

// Until it is yielded a plugin is the registry of what it will run: producers
// are added to it, and yielding turns the kit into the stream function that
// reads a trajectory.
export class Plugin<
  Pkg extends string,
  Id extends string,
  Extkits extends Extkits.Any,
  R = never,
> extends Effectable.Class<
  {
    readonly metrics: <ETrajectory, RTrajectory>(
      trajectory: Trajectory.TrajectoryStream<Extkits, ETrajectory, RTrajectory>,
    ) => Stream.Stream<
      MetricProducer.MetricResult<Extkits>,
      ProduceError | TrajectoryError | ETrajectory,
      RTrajectory
    >;
    readonly onResponse: OnResponse<Extkits>;
  },
  PluginError,
  R
> {
  constructor(
    readonly packageName: Pkg,
    readonly id: Id,
    readonly extkits: Extkits,
    readonly metricProducerKit: MetricProducerKit.MetricProducerKit<Extkits, R>,
    // A handler resolves its roles once, when the face is run, and closes over
    // them, so the outer effect is where its requirement is discharged.
    readonly onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>,
  ) {
    super();
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect() {
    const kit = this.metricProducerKit;
    const onResponse = this.onResponse;

    return Effect.gen(function* () {
      const context = yield* Effect.context<R>();
      const resolved = yield* provideKit(kit);

      return {
        metrics: MetricProducerKit.run(resolved),
        onResponse: yield* Effect.provideContext(onResponse, context),
      };
    });
  }
}

export const make = <
  const Pkg extends string,
  const Id extends string,
  Extkits extends Extkits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  extkits: Extkits,
  options: {
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, RHandler>;
  } = {},
): Plugin<Pkg, Id, Extkits, RHandler> =>
  new Plugin(
    packageName,
    id,
    extkits,
    MetricProducerKit.make(extkits),
    options.onResponse ?? Effect.succeed<OnResponse<Extkits>>(() => Effect.succeed([])),
  );

export type Any = Plugin<string, string, any, any>;

// A plugin is the registry of what it will run, so adding a producer is a
// combinator over it, the same shape as the kit's own `register`.
export const register =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.MetricProducerOf<Extkits, ExtOf<Extkits, Tag>, RProducer>,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <Pkg extends string, Id extends string, R>(
    plugin: Plugin<Pkg, Id, Extkits, R>,
  ): Plugin<Pkg, Id, Extkits, R | RProducer> =>
    new Plugin(
      plugin.packageName,
      plugin.id,
      plugin.extkits,
      plugin.metricProducerKit.pipe(
        MetricProducerKit.register<Extkits, Tag, RProducer>(tag, producer, metadata),
      ),
      plugin.onResponse,
    );

export const registerSession =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.SessionMetricProducerOf<Extkits, ExtOf<Extkits, Tag>, RProducer>,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <Pkg extends string, Id extends string, R>(
    plugin: Plugin<Pkg, Id, Extkits, R>,
  ): Plugin<Pkg, Id, Extkits, R | RProducer> =>
    new Plugin(
      plugin.packageName,
      plugin.id,
      plugin.extkits,
      plugin.metricProducerKit.pipe(
        MetricProducerKit.registerSession<Extkits, Tag, RProducer>(tag, producer, metadata),
      ),
      plugin.onResponse,
    );
