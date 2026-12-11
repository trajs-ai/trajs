import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";

import { BytesStore } from "@trajs/bytes";
import { Compress, Digest } from "@trajs/utils";
import { Effect, Layer, Schema, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Core from "#/index.ts";

// A trajectory is written as an exchange, so the digest and the CRC run here the
// way a platform runs them.
const names = {
  MD5: "md5",
  "SHA-1": "sha1",
  "SHA-256": "sha256",
  "SHA-384": "sha384",
  "SHA-512": "sha512",
} as const;

const digest = Digest.make((algorithm) =>
  Effect.sync(() => {
    if (algorithm.name === "CRC-32") {
      let value = 0;

      return {
        update: (chunk: Uint8Array) =>
          Effect.sync(() => {
            value = crc32(chunk, value);
          }),
        digest: Effect.sync(() => {
          const bytes = new Uint8Array(4);

          new DataView(bytes.buffer).setUint32(0, value);

          return bytes;
        }),
      };
    }

    const state = createHash(names[algorithm.name]);

    return {
      update: (chunk: Uint8Array) => Effect.sync(() => void state.update(chunk)),
      digest: Effect.sync(() => new Uint8Array(state.digest())),
    };
  }),
);

// The exchanges here keep their bodies as they are, so no codec is opened.
const compress = Compress.make(() => Effect.undefined);

const layers = Layer.mergeAll(BytesStore.layerMemory, digest, compress);

const echo = (parameters: Schema.Struct.Fields) =>
  Core.Tool.make("echo", {
    parameters: Schema.Struct(parameters),
    success: Schema.Struct(parameters),
    failure: Schema.TaggedStruct("EchoFailure", { message: Schema.String }),
  });

const kits = (toolkit: Core.Toolkit.Any) =>
  Core.ExtensionKits.merge({
    toolkit,
    event: Core.EventExtensionKit.empty,
    metric: Core.MetricExtensionKit.empty,
    extra: Core.ExtraExtensionKit.empty,
  });

const call = (params: Record<string, unknown>, id: string) =>
  Core.Response.makePart("tool-call", { id, name: "echo", params, providerExecuted: false });

const declaration = (
  session: Core.Trajectory.MainSession | Core.Trajectory.SubSession | Core.Trajectory.ResumeSession,
  toolkitPatch: Core.Toolkit.ToolkitRepresentationPatch = {},
) =>
  Core.Trajectory.SessionPart(Core.ExtraExtensionKit.empty).make({
    session,
    toolkitPatch,
    extra: {},
  });

const response = (toolkit: Core.Toolkit.Any, sessionId: number, value: Core.Response.AnyPart) =>
  Core.Session.ResponsePart({ toolkit, extra: Core.ExtraExtensionKit.empty }).make({
    sessionId,
    response: value,
    extra: {},
  });

const write = <Extkits extends Core.ExtensionKits.Any>(
  kit: Extkits,
  parts: ReadonlyArray<Core.Trajectory.TrajectoryPart<Extkits>>,
) =>
  Effect.gen(function* () {
    const store = yield* Core.TrajectoryStore.make();

    yield* store.set(kit)("trajectory", Stream.fromArray(parts));

    return store;
  });

const decode = <Extkits extends Core.ExtensionKits.Any>(
  store: Core.TrajectoryStore.TrajectoryStore,
  kit: Extkits,
) =>
  Effect.gen(function* () {
    const entry = yield* store.get(kit)("trajectory");

    return Array.from(yield* Stream.runCollect(entry.trajectory));
  });

const toolCalls = (parts: ReadonlyArray<Core.Trajectory.TrajectoryPart<Core.ExtensionKits.Any>>) =>
  parts.flatMap((part) =>
    part._tag === "Response" && part.response.type === "tool-call"
      ? [[part.sessionId, part.response.params] as const]
      : [],
  );

const program = <A, E>(
  effect: Effect.Effect<A, E, BytesStore.ByteStore | Compress.Compress | Digest.Digest>,
) => Effect.runPromise(effect.pipe(Effect.provide(layers)));

describe("Exchange", () => {
  it("decodes a trajectory whose tools the reader never declared", async () => {
    const writer = echo({ a: Schema.String });

    const store = await program(
      write(kits(Core.Toolkit.make(writer)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.Toolkit.toRepresentation(Core.Toolkit.make(writer)),
        ),
        response(Core.Toolkit.make(writer), 0, call({ a: "one" }, "call-1")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([[0, { a: "one" }]]);
  });

  it("states the toolkit in the declaration body, not in the footer metadata", async () => {
    const writer = echo({ a: Schema.String });
    const representation = Core.Toolkit.toRepresentation(Core.Toolkit.make(writer));

    const entry = await program(
      Effect.gen(function* () {
        const store = yield* write(kits(Core.Toolkit.make(writer)), [
          declaration({ _tag: "main", id: 0 }, representation),
          response(Core.Toolkit.make(writer), 0, call({ a: "one" }, "call-1")),
        ]);

        return yield* store.get(Core.ExtensionKits.empty)("trajectory");
      }),
    );

    const meta = entry.metas.find((meta) => meta._tag === "Session");

    expect(meta?.session).toEqual({ _tag: "main", id: 0 });

    const parts = await program(
      Stream.runCollect(entry.trajectory).pipe(Effect.map((chunk) => Array.from(chunk))),
    );

    const part = parts.find((part) => part._tag === "Session");

    expect(part?.toolkitPatch).toEqual(representation);
  });

  it("decodes each session with the toolkit that session declared", async () => {
    const first = echo({ a: Schema.String });
    const second = echo({ b: Schema.Finite });
    const firstKit = Core.Toolkit.make(first);
    const secondKit = Core.Toolkit.make(second);

    const call1 = response(firstKit, 0, call({ a: "one" }, "call-1"));

    const store = await program(
      write(kits(firstKit), [
        declaration({ _tag: "main", id: 0 }, Core.Toolkit.toRepresentation(firstKit)),
        call1,
        declaration(
          { _tag: "sub", id: 1, fork: call1.uuid },
          Core.Toolkit.toRepresentation(secondKit),
        ),
        response(secondKit, 1, call({ b: 2 }, "call-2")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { a: "one" }],
      [1, { b: 2 }],
    ]);
  });

  it("changes the toolkit a session uses from a resume onward", async () => {
    const before = echo({ a: Schema.String });
    const after = echo({ b: Schema.Finite });
    const first = response(Core.Toolkit.make(before), 0, call({ a: "one" }, "call-1"));

    const store = await program(
      write(kits(Core.Toolkit.make(before)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.Toolkit.toRepresentation(Core.Toolkit.make(before)),
        ),
        first,
        declaration(
          { _tag: "resume", resume: first.uuid },
          Core.Toolkit.toRepresentation(Core.Toolkit.make(after)),
        ),
        response(Core.Toolkit.make(after), 0, call({ b: 2 }, "call-2")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { a: "one" }],
      [0, { b: 2 }],
    ]);
  });

  it("decodes a fork with the toolkit of the session it continues", async () => {
    const writer = echo({ a: Schema.String });
    const kit = kits(Core.Toolkit.make(writer));

    // A fork states no patch of its own, so it continues with the parent's tools.
    const store = await program(
      Effect.gen(function* () {
        const producer = yield* Core.Produce.Producer.make(kit, { name: "main" });

        yield* producer.produceResponse({ response: call({ a: "one" }, "call-1") });
        const fork = yield* producer.fork({ name: "fork" });

        yield* fork.produceResponse({ response: call({ a: "two" }, "call-2") });
        yield* producer.end;

        const store = yield* Core.TrajectoryStore.make();

        yield* store.set(kit)("trajectory", Core.Produce.Producer.asStream(producer));

        return store;
      }),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { a: "one" }],
      [1, { a: "two" }],
    ]);
  });

  it("keeps the schema the reader declares for a tool the file states", async () => {
    const writer = echo({ a: Schema.String });
    const reader = echo({ a: Schema.String, extra: Schema.String });

    const store = await program(
      write(kits(Core.Toolkit.make(writer)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.Toolkit.toRepresentation(Core.Toolkit.make(writer)),
        ),
        response(Core.Toolkit.make(writer), 0, call({ a: "one" }, "call-1")),
      ]),
    );

    const exit = await program(Effect.exit(decode(store, kits(Core.Toolkit.make(reader)))));

    expect(exit._tag).toBe("Failure");
  });
});
