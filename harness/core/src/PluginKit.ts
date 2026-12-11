import * as ExtensionKits from "@trajs/core/ExtensionKits";
import type * as MetricProducer from "@trajs/core/produce/MetricProducer";
import * as MetricProducerKit from "@trajs/core/produce/MetricProducerKit";
import type * as Session from "@trajs/core/Session";
import * as SessionFile from "@trajs/core/SessionFile";
import { Effect, Effectable, Stream } from "effect";

import * as Plugin from "#/Plugin.ts";
import type { PluginError } from "#/PluginError.ts";

// A plugin reads what every plugin writes, so a kit consumes every plugin's
// consume kit and produces every plugin's produce kit.
type ConsumesOf<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: Plugins[I]["consume"];
};

type ProducesOf<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: Plugins[I]["produce"];
};

export type ConsumeOf<Plugins extends ReadonlyArray<Plugin.Any>> = ExtensionKits.Merge<
  ConsumesOf<Plugins>
>;

export type ProduceOf<Plugins extends ReadonlyArray<Plugin.Any>> = ExtensionKits.Merge<
  ProducesOf<Plugins>
>;

// A part carries the values of both kits its reader declares, so a round reads
// through the pair.
export type ExtkitsOf<Plugins extends ReadonlyArray<Plugin.Any>> = ExtensionKits.Merge<
  [...ConsumesOf<Plugins>, ...ProducesOf<Plugins>]
>;

// A kit runs every plugin, so it needs what running each of them needs.
type Requirements<Plugins extends ReadonlyArray<Plugin.Any>> = {
  [I in keyof Plugins]: Effect.Services<Plugins[I]>;
}[number];

// A kit answers the way one plugin over the merged kits answers. A round reads
// the view it is given and appends the parts every plugin returns.
type Handlers<Plugins extends ReadonlyArray<Plugin.Any>> = Readonly<{
  onResponse: (
    session: SessionFile.SessionFile<ExtkitsOf<Plugins>>,
  ) => Effect.Effect<ReadonlyArray<Session.SessionParts<ProduceOf<Plugins>>>, PluginError>;
  mapMetric: MetricProducer.MetricProducer<ExtkitsOf<Plugins>, ProduceOf<Plugins>>;
}>;

type PluginYielding<Plugins extends ReadonlyArray<Plugin.Any>> = Readonly<{
  asEffect(): Effect.Effect<Handlers<Plugins>, PluginError, Requirements<Plugins>>;
}>;

// A round appends the parts each plugin returns, and the plugins after it read
// the view those parts sit on.
const extend = <Plugins extends ReadonlyArray<Plugin.Any>>(
  session: SessionFile.SessionFile<ExtkitsOf<Plugins>>,
  appended: ReadonlyArray<Session.SessionParts<ProduceOf<Plugins>>>,
): SessionFile.SessionFile<ExtkitsOf<Plugins>> =>
  SessionFile.make({
    length: Effect.map(session.length, (length) => length + appended.length),
    at: (index) =>
      Effect.flatMap(session.length, (length) => {
        if (index < length) return session.at(index);

        const part = appended[index - length];

        if (part === undefined) return Effect.succeedNone;

        // SAFETY: the view reads the merged pair, and a part a plugin appends
        // states the produce side of it; the two sides sit in one kit.
        const view = part as Session.SessionParts<ExtkitsOf<Plugins>>;

        return Effect.succeedSome(view);
      }),
    // A part states the meta that positions it, so an appended part is one.
    metas: Effect.map(session.metas, (metas) => [...metas, ...appended]),
  });

// Plugins run in registration order, so each reads the view the plugins before
// it extended.
const respond =
  <Plugins extends ReadonlyArray<Plugin.Any>>(handlers: ReadonlyArray<Handlers<Plugins>>) =>
  (
    session: SessionFile.SessionFile<ExtkitsOf<Plugins>>,
  ): Effect.Effect<ReadonlyArray<Session.SessionParts<ProduceOf<Plugins>>>, PluginError> =>
    Effect.reduce(
      handlers,
      (): ReadonlyArray<Session.SessionParts<ProduceOf<Plugins>>> => [],
      (appended, handler) =>
        handler
          .onResponse(extend(session, appended))
          .pipe(Effect.map((parts) => [...appended, ...parts])),
    );

// A kit runs every plugin it registers. A round reads the view the harness
// freezes at this round's response, and every plugin appends to it in turn.
export class PluginKit<Plugins extends ReadonlyArray<Plugin.Any>> extends Effectable.Class<
  Handlers<Plugins>,
  PluginError,
  Requirements<Plugins> | MetricProducerKit.ProducersFor<ProduceOf<Plugins>>
> {
  readonly plugins: Plugins;
  readonly consume: ConsumeOf<Plugins>;
  readonly produce: ProduceOf<Plugins>;
  readonly extkits: ExtkitsOf<Plugins>;

  constructor(plugins: Plugins) {
    super();

    this.plugins = plugins;

    // SAFETY: `map` keeps the length and order of `Plugins`, and each `...Of`
    // type names the kit at that position.
    const consumes = plugins.map((plugin) => plugin.consume) as ConsumesOf<Plugins>;

    // SAFETY: as above, for the produce side.
    const produces = plugins.map((plugin) => plugin.produce) as ProducesOf<Plugins>;

    this.consume = ExtensionKits.merge(...consumes);
    this.produce = ExtensionKits.merge(...produces);
    this.extkits = ExtensionKits.merge(...consumes, ...produces);
  }

  asEffect(): Effect.Effect<
    Handlers<Plugins>,
    PluginError,
    Requirements<Plugins> | MetricProducerKit.ProducersFor<ProduceOf<Plugins>>
  > {
    // SAFETY: a plugin yields the handlers of its own kits, and the kit answers
    // over the merged kits; `Requirements` unions what yielding each needs.
    const yielding = this.plugins as ReadonlyArray<PluginYielding<Plugins>>;

    return Effect.all([
      Effect.forEach(yielding, (plugin) => plugin.asEffect()),
      MetricProducerKit.make(this.extkits, this.produce).asEffect(),
      Effect.context<MetricProducerKit.ProducersFor<ProduceOf<Plugins>>>(),
    ]).pipe(
      Effect.map(([handlers, producer, producers]) => ({
        onResponse: respond(handlers),
        mapMetric: (source) => Stream.provideContext(producer(source), producers),
      })),
    );
  }
}

export const make = <const Plugins extends ReadonlyArray<Plugin.Any>>(
  ...plugins: Plugins
): PluginKit<Plugins> => new PluginKit(plugins);
