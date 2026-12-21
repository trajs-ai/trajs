import { VersionedSchema } from "@trajs/utils";
import { Effect, Schema, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as MetricProducerKit from "#/produce/MetricProducerKit.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as ProduceStream from "#/produce/ProduceStream.ts";
import * as SessionQueue from "#/produce/SessionQueue.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";
import * as TrajectoryStream from "#/TrajectoryStream.ts";

const prompt = (value: string) => ({
  content: [
    Prompt.makeMessage("user", {
      content: [Prompt.makePart("text", { text: value })],
    }),
  ],
  modelId: "test-model",
});

const response = (value: string) => Response.makePart("text", { text: value });

const versioned = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.Struct({ _version: Schema.tag("1"), ...fields }).pipe(VersionedSchema.make);

const Counter = MetricExtension.make({
  packageName: "@trajs/test",
  id: "counter",
  success: versioned({ count: Schema.Natural }),
  failure: versioned({ reason: Schema.String }),
});

const metricKits = ExtensionKits.make({
  metric: MetricExtensionKit.make(Counter),
});

describe("ProduceStream", () => {
  it("produces the parts a session is fed", async () => {
    const parts = await Effect.runPromise(
      Effect.gen(function* () {
        const stream = yield* ProduceStream.make(ExtensionKits.empty);
        const queue = yield* stream.forkSession();

        yield* SessionQueue.enqueuePrompt(prompt("hello"))(queue);
        yield* SessionQueue.enqueueResponse(response("world"))(queue);

        return yield* stream.pipe(Stream.take(3), Stream.runCollect);
      }),
    );

    expect(parts.map((part) => part._tag)).toEqual(["Session", "Event", "Response"]);
  });

  it("records a live trajectory into sessions", async () => {
    const sessions = await Effect.runPromise(
      Effect.gen(function* () {
        const stream = yield* ProduceStream.make(ExtensionKits.empty);
        const queue = yield* stream.forkSession();

        yield* SessionQueue.enqueuePrompt(prompt("hello"))(queue);
        yield* SessionQueue.enqueueResponse(response("world"))(queue);

        return yield* stream.pipe(
          Stream.take(3),
          TrajectoryStream.sessionStreams(),
          Stream.mapEffect(([meta, parts]) =>
            parts.pipe(
              Stream.runCollect,
              Effect.map((parts) => [meta.session, parts] as const),
            ),
          ),
          Stream.runCollect,
        );
      }),
    );

    expect(sessions).toHaveLength(1);
    expect(sessions[0]![0]).toMatchObject({ _tag: "main", id: TrajectoryParts.mainSessionId });
    expect(sessions[0]![1].map((part) => part._tag)).toEqual(["Event", "Response"]);
  });

  it("forks a sub session from a recorded part", async () => {
    const parts = await Effect.runPromise(
      Effect.gen(function* () {
        const stream = yield* ProduceStream.make(ExtensionKits.empty);
        const queue = yield* stream.forkSession();

        yield* SessionQueue.enqueuePrompt(prompt("hello"))(queue);
        yield* SessionQueue.enqueueResponse(response("world"))(queue);

        return yield* stream.pipe(
          Stream.tap((part) =>
            part._tag === "Response"
              ? stream
                  .forkFromPart(part.uuid)
                  .pipe(Effect.flatMap(SessionQueue.enqueuePrompt(prompt("forked"))))
              : Effect.void,
          ),
          Stream.take(5),
          Stream.runCollect,
        );
      }),
    );

    expect(parts.map((part) => part._tag)).toEqual([
      "Session",
      "Event",
      "Response",
      "Session",
      "Event",
    ]);
    expect(parts[3]).toMatchObject({
      session: { _tag: "sub", id: 1, fork: parts[2]!.uuid },
    });
  });

  it("rejects forking from an unknown part", async () => {
    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const stream = yield* ProduceStream.make(ExtensionKits.empty);

        return yield* stream.forkFromPart("missing").pipe(Effect.flip);
      }),
    );

    expect(error).toBeInstanceOf(ProduceError);
    expect(error.reason).toMatchObject({ _tag: "ProduceNotFound", uuid: "missing" });
  });

  it("produces metrics alongside the trajectory", async () => {
    const kinds = await Effect.runPromise(
      Effect.gen(function* () {
        const base = yield* ProduceStream.make(metricKits);
        const queue = yield* base.forkSession();

        const kit = MetricProducerKit.make(metricKits.metric).pipe(
          MetricProducerKit.register(Counter.tag, (stream) =>
            stream.pipe(
              Stream.filter((part) => part._tag === "Response"),
              Stream.map(() => ({
                _tag: Counter.tag,
                data: { _tag: "Success", _version: "1", count: 1 },
              })),
            ),
          ),
        );

        const stream = ProduceStream.produceMetrics(kit)(base);

        yield* SessionQueue.enqueuePrompt(prompt("hello"))(queue);
        yield* SessionQueue.enqueueResponse(response("world"))(queue);

        return yield* stream.pipe(
          Stream.take(4),
          Stream.map((part) => part._tag),
          Stream.runCollect,
        );
      }),
    );

    expect(kinds.slice(0, 2)).toEqual(["Session", "Event"]);
    expect(kinds.slice(2).sort()).toEqual(["Metric", "Response"]);
  });
});
