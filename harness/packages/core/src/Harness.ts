import {
  Cache,
  EventExtension,
  ExtensionKits,
  ProduceError,
  Prompt,
  ResponseExtension,
  Session,
  SessionFile,
  Trajectory,
  TrajectoryFile,
  TrajectoryError,
  TrajectoryStore,
} from "@trajs/core";
import * as ProduceStream from "@trajs/core/produce/ProduceStream";
import {
  Array as Arr,
  Data,
  Effect,
  Effectable,
  Exit,
  Fiber,
  Predicate,
  Queue,
  Schema,
  Stream,
} from "effect";
import type * as KeyValueStore from "effect/persistence/KeyValueStore";

import * as EventPlugin from "#/EventPlugin.ts";
import * as EventPluginKit from "#/EventPluginKit.ts";
import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import * as MetricPlugin from "#/MetricPlugin.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";
import type * as Model from "#/Model.ts";
import * as ModelRole from "#/ModelRole.ts";
import type * as PluginError from "#/PluginError.ts";
import * as PluginKits from "#/PluginKits.ts";

export class HarnessMetadata extends Schema.Class<
  HarnessMetadata,
  { readonly brand: unique symbol }
>("HarnessMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

class ModelNotFound extends Data.TaggedError("ModelNotFound")<{
  readonly modelId: string;
}> {
  override get message(): string {
    return `No model is registered with id '${this.modelId}'`;
  }
}

export type HarnessError =
  | PluginError.PluginError
  | ProduceError
  | TrajectoryError
  | TrajectoryStore.TrajectoryStoreError
  | KeyValueStore.KeyValueStoreError
  | Schema.SchemaError
  | ModelNotFound;

export interface RunOptions {
  readonly cache?: Cache.CacheOptions;
}

export interface HarnessRun<Extkits extends ExtensionKits.Any, R> {
  readonly run: (
    input?: Prompt.Prompt,
    options?: RunOptions,
  ) => Trajectory.Trajectory<Extkits, HarnessError, R>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, HarnessError, ExtensionKits.DecodingServices<Extkits>>,
    HarnessError,
    R
  >;
}

type DependenciesOfPlugin<Plugin> =
  Plugin extends MetricPlugin.MetricPlugin<any, any, any, infer Deps extends Dependencies>
    ? DependencyServices<Deps>
    : never;

type DependenciesOfEventPlugin<Plugin> =
  Plugin extends EventPlugin.EventPlugin<any, any, any, infer Deps extends Dependencies>
    ? DependencyServices<Deps>
    : never;

type DependenciesOfKit<Kit> =
  Kit extends MetricPluginKit.MetricPluginKit<any, infer Plugins>
    ? DependenciesOfPlugin<Plugins>
    : never;

type DependenciesOfEventKit<Kit> =
  Kit extends EventPluginKit.EventPluginKit<any, infer Plugins>
    ? DependenciesOfEventPlugin<Plugins>
    : never;

const eventOnResponse = <Kit extends EventPluginKit.Any>(kit: Kit) => kit.asEffect();

const metricProducerOf = <Kit extends MetricPluginKit.Any>(kit: Kit) => kit.asEffect();

type PluginRequirementsOf<Kits extends PluginKits.Any> =
  | (ReturnType<typeof eventOnResponse<Kits["event"]>> extends Effect.Effect<
      any,
      any,
      infer Requirements
    >
      ? Requirements
      : never)
  | (ReturnType<typeof metricProducerOf<Kits["metric"]>> extends Effect.Effect<
      any,
      any,
      infer Requirements
    >
      ? Requirements
      : never);

type MetricProducerOf<Kits extends PluginKits.Any> =
  ReturnType<typeof metricProducerOf<Kits["metric"]>> extends Effect.Effect<
    infer Producer,
    any,
    any
  >
    ? Producer
    : never;

type HarnessDependencies =
  | TrajectoryStore.TrajectoryStore
  | KeyValueStore.KeyValueStore
  | typeof ModelRole.Registry.Identifier;

type RuntimeDependencies<Kits extends PluginKits.Any> =
  | HarnessDependencies
  | ExtensionKits.EncodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | ExtensionKits.DecodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | DependenciesOfEventKit<PluginKits.EventPluginKitOf<Kits>>
  | DependenciesOfKit<PluginKits.MetricPluginKitOf<Kits>>;

const makeRun = <Kits extends PluginKits.Any>(
  harness: { readonly id: string; readonly pluginKits: Kits },
  onResponse: EventPlugin.OnResponse<
    EventExtension.Any,
    DependenciesOfEventKit<PluginKits.EventPluginKitOf<Kits>>
  >,
  metricProducer: MetricProducerOf<Kits>,
): HarnessRun<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>> => {
  const extkits = PluginKits.extensionKits(harness.pluginKits);

  type Extkits = PluginKits.ExtensionKitsOf<Kits>;

  const run: HarnessRun<Extkits, RuntimeDependencies<Kits>>["run"] = (input, options) =>
    Effect.gen(function* () {
      const store = yield* TrajectoryStore.TrajectoryStore;
      const models = yield* ModelRole.Registry;

      const responseSchema = Schema.Array(
        ResponseExtension.Response(extkits.tool.exts, extkits.response.exts),
      );

      const modelFor = (
        modelId?: string,
      ): Effect.Effect<ModelRole.Model<Model.Model>, ModelNotFound> => {
        if (modelId === undefined) return Effect.succeed(models.default);

        return Effect.fromOption(models.get(modelId), () => new ModelNotFound({ modelId }));
      };

      const producer = yield* ProduceStream.make(extkits);
      const queue = yield* producer.forkSession();

      const trajectory: Trajectory.Trajectory<
        Extkits,
        HarnessError,
        RuntimeDependencies<Kits>
      > = harness.pluginKits.metric.plugins.length === 0
        ? producer
        : yield* Effect.gen(function* () {
            const [source, metricSource] = yield* producer.pipe(
              Stream.broadcastN({ n: 2, capacity: 16 }),
            );

            const metricPart = Session.MetricPart({ metric: extkits.metric });

            const metrics = metricProducer(
              Trajectory.castKits(metricSource, ExtensionKits.empty),
            ).pipe(
              Stream.map((metric) =>
                metricPart.make({ extTag: metric._tag, metric, attach: metric.attach }),
              ),
            );

            return source.pipe(Stream.merge(metrics));
          });

      const [cacheSource, storeSource] = yield* trajectory.pipe(
        Stream.broadcastN({ n: 2, capacity: 16 }),
      );

      const cached = yield* Cache.cacheStreams(extkits)(cacheSource, options?.cache);

      const file = cached.file;

      const storeSink = yield* store.write(extkits)(harness.id);

      const storeFiber = yield* Stream.run(storeSource, storeSink).pipe(
        Effect.asVoid,
        Effect.forkScoped,
      );

      const written = yield* Queue.unbounded<string>();

      const cacheFiber = yield* cached.stream.pipe(
        Stream.tap((part) => Queue.offer(written, part.uuid)),
        Stream.runDrain,
        Effect.forkScoped,
      );

      const waitForConsumer = <A, E>(fiber: Fiber.Fiber<A, E>) =>
        Fiber.join(fiber).pipe(Effect.flatMap(() => Effect.never));

      const waitForFailure = Effect.race(waitForConsumer(cacheFiber), waitForConsumer(storeFiber));

      const awaitWritten = (uuid: string) =>
        Effect.gen(function* () {
          let next = yield* Queue.take(written).pipe(Effect.race(waitForFailure));

          while (next !== uuid) {
            next = yield* Queue.take(written).pipe(Effect.race(waitForFailure));
          }
        });

      const appendPart = (part: Session.SessionParts<Extkits>) =>
        Effect.gen(function* () {
          if (!(yield* Queue.offer(queue, part))) return yield* ProduceError.ended();

          yield* awaitWritten(part.uuid);
        });

      const appendPrompt = (prompt: Prompt.Prompt, modelId?: string) =>
        appendPart(
          queue.parts.prompt({
            sessionId: queue.sessionId,
            content: prompt.content,
            modelId,
          }),
        );

      const appendEvents = (events: ReadonlyArray<EventExtension.Event<EventExtension.Any>>) =>
        Effect.forEach(
          events,
          (event) =>
            appendPart(
              queue.parts.event({
                sessionId: queue.sessionId,
                extTag: event._tag,
                event,
              }),
            ),
          { discard: true },
        );

      const sessionFile = Effect.gen(function* () {
        const length = yield* file.length;
        const trajectory = yield* file.atRange(0, length);

        const parts = trajectory.filter(
          (part): part is Session.SessionParts<Extkits> => !Predicate.isTagged(part, "Session"),
        );

        const metas = yield* file.metas;

        return SessionFile.castKits(
          SessionFile.make({
            length: Effect.succeed(parts.length),
            at: (index) => Effect.succeed(Arr.get(parts, index)),
            atRange: (start, end) => {
              const from = Math.max(0, Math.trunc(start));
              const until = Math.min(parts.length, Math.trunc(end));

              return Effect.succeed(parts.slice(from, until));
            },
            metas: Effect.succeed(
              metas.filter(
                (meta): meta is Session.SessionPartMetas => !Predicate.isTagged(meta, "Session"),
              ),
            ),
          }),
          ExtensionKits.empty,
        );
      });

      const generate = (prompt: Prompt.Prompt, history: Prompt.Prompt, modelId?: string) =>
        Effect.gen(function* () {
          yield* appendPrompt(prompt, modelId);

          const model = yield* modelFor(modelId);

          const response = yield* model.service.languageModel.generateText({
            prompt: Prompt.concat(history, prompt),
          });

          const parts = yield* Schema.decodeUnknownEffect(responseSchema)(response.content);

          yield* Effect.forEach(
            parts,
            (part) =>
              appendPart(
                queue.parts.response({
                  sessionId: queue.sessionId,
                  response: part,
                }),
              ),
            { discard: true },
          );
        });

      const process = Effect.gen(function* () {
        if (input !== undefined) yield* generate(input, Prompt.empty);

        while (true) {
          const session = yield* sessionFile;
          const previous = yield* SessionFile.asStream(session).pipe(Session.toPrompt);
          const response = yield* onResponse(session);
          const events = response.events ?? [];

          const history =
            response.history === undefined
              ? previous
              : Prompt.isPrompt(response.history)
                ? response.history
                : response.history(previous);

          yield* appendEvents(events);

          if (events.every((event) => event.prompt === undefined)) break;

          yield* generate(response.prompt ?? Prompt.empty, history, response.modelId);
        }
      });

      const result = yield* process.pipe(Effect.exit);

      yield* Queue.shutdown(queue);

      const [cacheResult, storeResult] = yield* Effect.all([
        Fiber.await(cacheFiber),
        Fiber.await(storeFiber),
      ]);

      yield* Exit.match(result, {
        onFailure: Effect.failCause,
        onSuccess: Effect.succeed,
      });
      yield* Exit.match(cacheResult, {
        onFailure: Effect.failCause,
        onSuccess: Effect.succeed,
      });
      yield* Exit.match(storeResult, {
        onFailure: Effect.failCause,
        onSuccess: Effect.succeed,
      });

      return TrajectoryFile.toStream(file);
    }).pipe(Effect.scoped, Stream.unwrap);

  const trajectory = Effect.gen(function* () {
    const store = yield* TrajectoryStore.TrajectoryStore;
    const stored = yield* store.get(extkits)(harness.id);

    return yield* Cache.cache(extkits)(stored);
  });

  return { run, trajectory };
};

export class Harness<Kits extends PluginKits.Any, R = never> extends Effectable.Class<
  HarnessRun<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>>,
  HarnessError,
  R | PluginRequirementsOf<Kits>
> {
  readonly id: string;
  readonly metadata: HarnessMetadata;
  readonly pluginKits: Kits;

  constructor(options: {
    readonly id: string;
    readonly metadata: HarnessMetadata;
    readonly pluginKits: Kits;
  }) {
    super();

    this.id = options.id;
    this.metadata = options.metadata;
    this.pluginKits = options.pluginKits;
  }

  asEffect(): Effect.Effect<
    HarnessRun<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>>,
    HarnessError,
    R | PluginRequirementsOf<Kits>
  > {
    return Effect.all({
      onResponse: eventOnResponse(this.pluginKits.event),
      metricProducer: metricProducerOf(this.pluginKits.metric),
    }).pipe(
      Effect.map(({ onResponse, metricProducer }) => makeRun(this, onResponse, metricProducer)),
    );
  }
}

export type Any = Harness<PluginKits.Any, any>;

export const make = <Kits extends PluginKits.Any>({
  id,
  pluginKits,
  name,
  description,
}: {
  readonly id: string;
  readonly pluginKits: Kits;
  readonly name?: string;
  readonly description?: string;
}): Harness<Kits> =>
  new Harness({
    id,
    metadata: new HarnessMetadata({ name, description }),
    pluginKits,
  });

export const empty = make({ id: "@trajs/harness/empty", pluginKits: PluginKits.empty });

type EventKitOf<Plugin extends EventPlugin.Any> = ReturnType<typeof EventPluginKit.make<[Plugin]>>;

type MetricKitOf<Plugin extends MetricPlugin.Any> = ReturnType<
  typeof MetricPluginKit.make<[Plugin]>
>;

export const registerEvent =
  <Plugin extends EventPlugin.Any>(plugin: Plugin) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<[Kits, PluginKits.FromEvent<EventKitOf<Plugin>>]>,
    RHarness | EventPlugin.RequirementOf<Plugin>
  > =>
    new Harness({
      id: harness.id,
      metadata: harness.metadata,
      pluginKits: PluginKits.merge(
        harness.pluginKits,
        PluginKits.make({ event: EventPluginKit.make(plugin) }),
      ),
    });

export const registerMetric =
  <Plugin extends MetricPlugin.Any>(plugin: Plugin) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<[Kits, PluginKits.FromMetric<MetricKitOf<Plugin>>]>,
    RHarness | MetricPlugin.RequirementOf<Plugin>
  > =>
    new Harness({
      id: harness.id,
      metadata: harness.metadata,
      pluginKits: PluginKits.merge(
        harness.pluginKits,
        PluginKits.make({ metric: MetricPluginKit.make(plugin) }),
      ),
    });
