import { MetricExtension, MetricExtensionKit } from "@trajs/core";
import { MetricPlugin } from "@trajs/harness";
import { VersionedSchema } from "@trajs/utils";
import { Effect, Predicate, Schema, Stream } from "effect";
import { AiError, Tokenizer } from "effect/ai";

import { makeCounter } from "#/internal/count.ts";

const packageName = "@trajs/tokenize";

const Estimate = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  tokens: Schema.Natural,
  text: Schema.Natural,
  reasoning: Schema.Natural,
  toolCall: Schema.Natural,
  toolResult: Schema.Natural,
  media: Schema.Natural,
}).pipe(VersionedSchema.make);

const Uncounted = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  reason: AiError.AiError,
}).pipe(VersionedSchema.make);

export const tokenEstimate = MetricExtension.make({
  packageName,
  id: "estimate",
  name: "Token estimate",
  description: "Token count and composition of the session prompt after this part.",
  success: Estimate,
  failure: Uncounted,
});

export const plugin = MetricPlugin.make(
  packageName,
  "tokenize",
  MetricExtensionKit.make(tokenEstimate),
  {
    dependencies: [Tokenizer.Tokenizer],
  },
);

export interface Options {
  readonly media?: "openai" | "openai-patch" | "anthropic";
}

const { Success, Failure } = tokenEstimate.data.table;

export const layer = (options: Options = {}) =>
  plugin.toSessionLayer((session) =>
    Effect.gen(function* () {
      const counter = makeCounter(yield* Tokenizer.Tokenizer, options);

      return session.pipe(
        Stream.filter((part) => !Predicate.isTagged(part, "Metric")),
        Stream.mapEffect((part) =>
          counter(part).pipe(
            Effect.map((count) => Success.self.make(count)),
            Effect.catchTag("AiError", (reason) => Effect.succeed(Failure.self.make({ reason }))),
            Effect.map((data) => ({ _tag: tokenEstimate.tag, attach: [part.uuid] as const, data })),
          ),
        ),
      );
    }).pipe(Stream.unwrap),
  );
