import {
  Cache,
  ExtensionKits,
  ProduceError,
  Prompt,
  ResponseExtension,
  Session,
  SessionExtension,
  type StreamingTrajectory,
  Trajectory,
  type TrajectoryFile,
  TrajectoryError,
  TrajectoryStore,
} from "@trajs/core";
import { Effect, Effectable, Schema, Stream } from "effect";
import type { KeyValueStore } from "effect/persistence";

import type * as EventPluginKit from "#/EventPluginKit.ts";
import type * as MetricPluginKit from "#/MetricPluginKit.ts";
import * as ModelRegistry from "#/ModelRegistry.ts";
import type { PluginError } from "#/PluginError.ts";
import * as PluginKits from "#/PluginKits.ts";
import type * as ToolPluginKit from "#/ToolPluginKit.ts";

export class HarnessMetadata extends Schema.Class<
  HarnessMetadata,
  { readonly brand: unique symbol }
>("HarnessMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type HarnessError =
  | PluginError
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

  readonly stream: (
    input?: Prompt.Prompt,
    options?: RunOptions,
  ) => StreamingTrajectory.StreamingTrajectory<Extkits, HarnessError, R>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, HarnessError, ExtensionKits.DecodingServices<Extkits>>,
    HarnessError,
    R
  >;
}

type HarnessDependencies =
  | KeyValueStore.KeyValueStore
  | typeof ModelRegistry.ModelRegistry.Identifier;

type RuntimeDependencies<Kits extends PluginKits.Any> =
  | HarnessDependencies
  | ExtensionKits.EncodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | ExtensionKits.DecodingServices<PluginKits.ExtensionKitsOf<Kits>>
  | ToolPluginKit.DependenciesOf<PluginKits.ToolPluginsOf<Kits>>
  | EventPluginKit.DependenciesOf<PluginKits.EventPluginsOf<Kits>>
  | MetricPluginKit.DependenciesOf<PluginKits.MetricPluginsOf<Kits>>;

interface HarnessRuntime<Kits extends PluginKits.Any> {
  readonly toolkit: ToolPluginKit.WithHandlerOf<PluginKits.ToolPluginsOf<Kits>>;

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
  onResponse: EventPluginKit.OnResponseOf<PluginKits.EventPluginsOf<Kits>>,
  metricProducer: MetricPluginKit.ProducerOf<PluginKits.MetricPluginsOf<Kits>>,
  toolkit: ToolPluginKit.WithHandlerOf<PluginKits.ToolPluginsOf<Kits>>,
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

      throw new Error("not implemented");
    });

  const runSession: HarnessRuntime<Kits>["runSession"] = (id) =>
    Effect.gen(function* () {
      const store = yield* TrajectoryStore.TrajectoryStore;
      const sessionId = id ?? crypto.randomUUID();
      const sink = yield* store.write(extkits)(sessionId);

      throw new Error("not implemented");
    });

  return { toolkit, runSession };
};

export class Harness<Kits extends PluginKits.Any, R = never> extends Effectable.Class<
  HarnessRuntime<Kits>,
  HarnessError,
  R | PluginKits.RequirementsOf<Kits>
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
    HarnessRuntime<Kits>,
    HarnessError,
    R | PluginKits.RequirementsOf<Kits>
  > {
    const toolKit: ToolPluginKit.ToolPluginKit<PluginKits.ToolPluginsOf<Kits>> =
      this.pluginKits.tool;

    const eventKit: EventPluginKit.EventPluginKit<PluginKits.EventPluginsOf<Kits>> =
      this.pluginKits.event;

    const metricKit: MetricPluginKit.MetricPluginKit<PluginKits.MetricPluginsOf<Kits>> =
      this.pluginKits.metric;

    return Effect.all({
      toolkit: toolKit.asEffect(),
      onResponse: eventKit.asEffect(),
      metricProducer: metricKit.asEffect(),
    }).pipe(
      Effect.map(({ toolkit, onResponse, metricProducer }) =>
        makeRuntime(this.pluginKits, onResponse, metricProducer, toolkit),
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
