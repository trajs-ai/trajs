import {
  Cache,
  ExtensionKits,
  ProduceError,
  Prompt,
  ResponseExtension,
  Session,
  SessionExtension,
  SessionFile,
  Trajectory,
  type TrajectoryFile,
  TrajectoryError,
  TrajectoryStore,
} from "@trajs/core";
import type * as EventExtensionKit from "@trajs/core/EventExtensionKit";
import {
  Array as Arr,
  type Cause,
  Deferred,
  Effect,
  Effectable,
  Exit,
  Predicate,
  Queue,
  Schema,
  Sink,
  Stream,
} from "effect";
import type * as KeyValueStore from "effect/persistence/KeyValueStore";

import * as EventPlugin from "#/EventPlugin.ts";
import * as EventPluginKit from "#/EventPluginKit.ts";
import * as MetricPlugin from "#/MetricPlugin.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";
import * as ModelRegistry from "#/ModelRegistry.ts";
import type * as PluginError from "#/PluginError.ts";
import * as PluginKits from "#/PluginKits.ts";

export class HarnessMetadata extends Schema.Class<
  HarnessMetadata,
  { readonly brand: unique symbol }
>("HarnessMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type HarnessError =
  | PluginError.PluginError
  | ProduceError
  | TrajectoryError
  | TrajectoryStore.TrajectoryStoreError
  | KeyValueStore.KeyValueStoreError
  | Schema.SchemaError
  | ModelRegistry.ModelNotFound;

export interface RunOptions {
  readonly cache?: Cache.CacheOptions;
}

export interface HarnessSession<Extkits extends ExtensionKits.Any, R> {
  readonly id: string;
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

const eventOnResponse = <Produce extends EventExtensionKit.Any, Plugins extends EventPlugin.Any>(
  kit: EventPluginKit.EventPluginKit<Produce, Plugins>,
) => kit.asEffect();

const metricProducersOf = <Plugins extends MetricPlugin.Any>(plugins: ReadonlyArray<Plugins>) =>
  Effect.forEach(plugins, (plugin) => MetricPluginKit.make(plugin).asEffect());

type EventPluginsOf<Kits extends PluginKits.Any> = Kits["event"]["plugins"][number];

type MetricPluginsOf<Kits extends PluginKits.Any> = Kits["metric"]["plugins"][number];

type PluginRequirementsOf<Kits extends PluginKits.Any> =
  | EventPluginKit.RequirementsOf<EventPluginsOf<Kits>>
  | MetricPluginKit.RequirementsOf<MetricPluginsOf<Kits>>;

type HarnessDependencies =
  | KeyValueStore.KeyValueStore
  | typeof ModelRegistry.ModelRegistry.Identifier;

type RuntimeDependencies<Kits extends PluginKits.Any> =
  | HarnessDependencies
  | ExtensionKits.EncodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | ExtensionKits.DecodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | EventPluginKit.DependenciesOf<EventPluginsOf<Kits>>
  | MetricPluginKit.DependenciesOf<MetricPluginsOf<Kits>>;

interface HarnessRuntime<Kits extends PluginKits.Any> {
  readonly runSession: (
    id?: string,
  ) => Effect.Effect<
    HarnessSession<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>>,
    TrajectoryStore.TrajectoryStoreError,
    TrajectoryStore.TrajectoryStore
  >;
}

const makeRuntime = <Kits extends PluginKits.Any>(
  pluginKits: Kits,
  onResponse: EventPluginKit.OnResponseOf<EventPluginsOf<Kits>>,
  metricProducers: Effect.Success<ReturnType<typeof metricProducersOf<MetricPluginsOf<Kits>>>>,
): HarnessRuntime<Kits> => {
  const extkits = PluginKits.toExtensionKits(pluginKits);

  type Extkits = PluginKits.ExtensionKitsOf<Kits>;

  type ProcessPart = Exclude<Trajectory.TrajectoryParts<Extkits>, Session.AnyMetricPart>;

  const parts = Session.parts(extkits);

  const run = (input?: Prompt.Prompt, options?: RunOptions) =>
    Effect.gen(function* () {
      const models = yield* ModelRegistry.ModelRegistry;

      const responseSchema = Schema.Array(
        ResponseExtension.Response(extkits.tool.exts, extkits.response.exts),
      );

      const file = yield* Cache.cache(extkits)(Stream.empty, options?.cache);

      const sessionId = SessionExtension.mainSessionId;

      const mainSession = SessionExtension.MainSession(extkits.session).make({
        id: sessionId,
        extensions: {},
      });

      const sessionPart = Trajectory.SessionPart({ session: extkits.session }).make({
        session: mainSession,
      });

      const queues = yield* Effect.forEach(metricProducers, () =>
        Queue.bounded<ReadonlyArray<ProcessPart>, Cause.Done>(0),
      );

      const offer = (chunk: ReadonlyArray<ProcessPart>) =>
        Effect.forEach(queues, (queue) => Queue.offer(queue, chunk), { discard: true });

      const withMetrics = <R>(process: Stream.Stream<ProcessPart, never, R>) => {
        if (queues.length === 0)
          return process.pipe(
            Stream.mapArrayEffect((chunk) => file.concat(chunk).pipe(Effect.as(chunk))),
          );

        const emit = (chunk: Arr.NonEmptyReadonlyArray<Trajectory.TrajectoryParts<Extkits>>) => {
          const written = Deferred.makeUnsafe<void>();
          const wait = Deferred.await(written).pipe(Stream.fromEffectDrain);

          return Stream.make({ chunk, written }).pipe(Stream.concat(wait));
        };

        const metrics = queues.map((queue, index) => {
          const source = Stream.fromQueue(queue).pipe(
            Stream.flattenIterable,
            Trajectory.castKits(ExtensionKits.empty),
          );

          const session = source.pipe(
            Stream.filter((part) => !Predicate.isTagged(part, "Session")),
          );

          return metricProducers[index](Object.assign(source, { session })).pipe(
            Stream.map((metric) =>
              parts.metric({ extTag: metric._tag, metric, attach: metric.attach }),
            ),
            Stream.chunks,
            Stream.flatMap(emit),
            Stream.ensuring(Queue.shutdown(queue)),
          );
        });

        const trajectory = process.pipe(
          Stream.chunks,
          // Emit each chunk before a metric can refer to its parts.
          Stream.flatMap((chunk) => {
            const publish = offer(chunk).pipe(Stream.fromEffectDrain);

            return emit(chunk).pipe(Stream.concat(publish));
          }),
          Stream.onEnd(Effect.forEach(queues, Queue.end, { discard: true })),
        );

        const merged = Stream.mergeAll(metrics, { concurrency: "unbounded" });

        return trajectory.pipe(
          Stream.merge(merged),
          Stream.mapEffect(({ chunk, written }) =>
            file
              .concat(chunk)
              .pipe(Effect.andThen(Deferred.succeed(written, undefined)), Effect.as(chunk)),
          ),
          Stream.flattenArray,
        );
      };

      const sessionFile = Effect.gen(function* () {
        // Wait for each producer to ask for more input before taking the snapshot.
        yield* offer([]);

        const length = yield* file.length;
        const trajectory = yield* file.atRange(0, length);

        const parts = trajectory.filter(
          (part): part is Session.SessionParts<Extkits> => !Predicate.isTagged(part, "Session"),
        );

        const metas = (yield* file.metas).slice(0, trajectory.length);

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

      const generate = (prompt: Prompt.Prompt, history: Prompt.Prompt, modelId?: string) => {
        const content = Effect.gen(function* () {
          const model = yield* models.get(modelId);

          const response = yield* model.service.languageModel.generateText({
            prompt: Prompt.concat(history, prompt),
          });

          return yield* Schema.decodeUnknownEffect(responseSchema)(response.content);
        });

        const responses = Stream.fromArrayEffect(content).pipe(
          Stream.map((response) => parts.response({ sessionId, response })),
        );

        return Stream.sync(() =>
          parts.prompt({ sessionId, content: prompt.content, modelId }),
        ).pipe(Stream.concat(responses));
      };

      const turn = Effect.gen(function* () {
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

        const stream = Stream.fromArray(events).pipe(
          Stream.map((event) => parts.event({ sessionId, extTag: event._tag, event })),
        );

        if (events.every((event) => event.prompt === undefined)) return { stream, done: true };

        const next = generate(response.prompt ?? Prompt.empty, history, response.modelId);

        return { stream: stream.pipe(Stream.concat(next)), done: false };
      });

      const turns = Stream.fromEffectRepeat(turn).pipe(
        Stream.takeUntil(({ done }) => done),
        Stream.flatMap(({ stream }) => stream),
      );

      // Finish the recorded prefix before reporting a producer failure.
      let result: Exit.Exit<void, HarnessError> = Exit.void;

      const endWithFailure = (cause: Cause.Cause<HarnessError>) => {
        result = Exit.failCause(cause);

        return Stream.empty;
      };

      const process = Stream.make(sessionPart).pipe(
        Stream.concat(input === undefined ? Stream.empty : generate(input, Prompt.empty)),
        Stream.concat(turns),
        Stream.catchCause(endWithFailure),
      );

      return {
        stream: process.pipe(withMetrics, Stream.catchCause(endWithFailure)),
        result: Effect.suspend(() => result),
      };
    });

  const runSession: HarnessRuntime<Kits>["runSession"] = (id) =>
    Effect.gen(function* () {
      const store = yield* TrajectoryStore.TrajectoryStore;
      const sessionId = id ?? crypto.randomUUID();
      const sink = yield* store.write(extkits)(sessionId);

      const record: HarnessSession<Extkits, RuntimeDependencies<Kits>>["run"] = (input, options) =>
        Effect.gen(function* () {
          const { stream, result } = yield* run(input, options);
          const stored = yield* Deferred.make<void, TrajectoryStore.TrajectoryStoreError>();

          return stream.pipe(
            Stream.interruptWhen(
              Deferred.await(stored).pipe(Effect.flatMap(() => ProduceError.ended())),
            ),
            Stream.tapSink(
              sink.pipe(Sink.onExit((exit) => Deferred.done(stored, Exit.asVoid(exit)))),
            ),
            Stream.onEnd(result),
          );
        }).pipe(Stream.unwrap);

      const trajectory = Effect.gen(function* () {
        const stored = yield* store.get(extkits)(sessionId);

        return yield* Cache.cache(extkits)(stored);
      });

      return { id: sessionId, run: record, trajectory };
    });

  return { runSession };
};

export class Harness<Kits extends PluginKits.Any, R = never> extends Effectable.Class<
  HarnessRuntime<Kits>,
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

  asEffect(): Effect.Effect<HarnessRuntime<Kits>, HarnessError, R | PluginRequirementsOf<Kits>> {
    return Effect.all({
      onResponse: eventOnResponse<Kits["event"]["produce"], EventPluginsOf<Kits>>(
        this.pluginKits.event,
      ),
      metricProducers: metricProducersOf<MetricPluginsOf<Kits>>(this.pluginKits.metric.plugins),
    }).pipe(
      Effect.map(({ onResponse, metricProducers }) =>
        makeRuntime(this.pluginKits, onResponse, metricProducers),
      ),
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
