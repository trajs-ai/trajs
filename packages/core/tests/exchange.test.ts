import { createHash } from "node:crypto";

import { BytesStore } from "@trajs/bytes";
import { Compress, Digest, VersionedSchema } from "@trajs/utils";
import { Effect, Layer, Schema, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Core from "#/index.ts";

const names = {
  MD5: "md5",
  "SHA-1": "sha1",
  "SHA-256": "sha256",
  "SHA-384": "sha384",
  "SHA-512": "sha512",
} as const;

const digest = Digest.make((algorithm) =>
  Effect.sync(() => {
    const state = createHash(names[algorithm.name]);

    return {
      update: (chunk: Uint8Array) => Effect.sync(() => void state.update(chunk)),
      digest: Effect.sync(() => new Uint8Array(state.digest())),
    };
  }),
);

const compress = Compress.make(() => Effect.undefined);

const layers = Layer.mergeAll(BytesStore.layerMemory, digest, compress);

const versioned = (fields: Schema.Struct.Fields) =>
  VersionedSchema.make(Schema.Struct({ version: Schema.tag("1"), ...fields }));

const echo = (fields: Schema.Struct.Fields) => {
  const service = Core.ToolExtension.makeService({
    packageName: "@trajs/core",
    id: "echo",
    parameters: versioned(fields),
    success: versioned(fields),
    failure: versioned({ message: Schema.String }),
  });

  return Effect.runSync(
    Effect.gen(function* () {
      const extension = yield* service;

      return extension;
    }).pipe(Effect.provide(service.layer)),
  );
};

const kits = <Kit extends Core.ToolExtensionKit.Any>(tool: Kit) =>
  Core.ExtensionKits.merge({
    tool,
    event: Core.EventExtensionKit.empty,
    metric: Core.MetricExtensionKit.empty,
    extra: Core.ExtraExtensionKit.empty,
  });

const call = (params: Record<string, unknown>, id: string) =>
  Core.Response.makePart("tool-call", { id, name: "echo", params, providerExecuted: false });

const declaration = (
  session: Core.Trajectory.MainSession | Core.Trajectory.SubSession | Core.Trajectory.ResumeSession,
  toolkitPatch: Core.ToolExtensionKit.ToolkitRepresentationPatch = {},
) =>
  Core.Trajectory.SessionPart(Core.ExtraExtensionKit.empty).make({
    session,
    toolkitPatch,
    extra: {},
  });

const response = <Kit extends Core.ToolExtensionKit.Any>(
  tool: Kit,
  sessionId: number,
  value: Core.Response.AnyPart,
) =>
  Core.Session.ResponsePart({
    toolkit: Core.ToolExtensionKit.toToolkit(tool),
    extra: Core.ExtraExtensionKit.empty,
  }).make({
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

    yield* store.set(kit)("trajectory", Stream.fromArray(parts)).pipe(Effect.asVoid);

    return store;
  });

const decode = <Extkits extends Core.ExtensionKits.Any>(
  store: Core.TrajectoryStore.TrajectoryStore,
  kit: Extkits,
) =>
  Effect.gen(function* () {
    const entry = yield* store.get(kit)("trajectory");

    return Array.from(yield* Stream.runCollect(entry));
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
      write(kits(Core.ToolExtensionKit.make(writer)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.ToolExtensionKit.toRepresentation(Core.ToolExtensionKit.make(writer)),
        ),
        response(Core.ToolExtensionKit.make(writer), 0, call({ version: "1", a: "one" }, "call-1")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([[0, { version: "1", a: "one" }]]);
  });

  it("states the toolkit in the declaration body, not in the footer metadata", async () => {
    const writer = echo({ a: Schema.String });

    const representation = Core.ToolExtensionKit.toRepresentation(
      Core.ToolExtensionKit.make(writer),
    );

    const entry = await program(
      Effect.gen(function* () {
        const store = yield* write(kits(Core.ToolExtensionKit.make(writer)), [
          declaration({ _tag: "main", id: 0 }, representation),
          response(
            Core.ToolExtensionKit.make(writer),
            0,
            call({ version: "1", a: "one" }, "call-1"),
          ),
        ]);

        return yield* store.get(Core.ExtensionKits.empty)("trajectory");
      }),
    );

    const meta = entry.metas.find((meta) => meta._tag === "Session");

    expect(meta?.session).toEqual({ _tag: "main", id: 0 });

    const parts = await program(
      Stream.runCollect(entry).pipe(Effect.map((chunk) => Array.from(chunk))),
    );

    const part = parts.find((part) => part._tag === "Session");

    expect(part?.toolkitPatch).toEqual(representation);
  });

  it("decodes each session with the toolkit that session declared", async () => {
    const first = echo({ a: Schema.String });
    const second = echo({ b: Schema.Finite });
    const firstKit = Core.ToolExtensionKit.make(first);
    const secondKit = Core.ToolExtensionKit.make(second);

    const call1 = response(firstKit, 0, call({ version: "1", a: "one" }, "call-1"));

    const store = await program(
      write(kits(firstKit), [
        declaration({ _tag: "main", id: 0 }, Core.ToolExtensionKit.toRepresentation(firstKit)),
        call1,
        declaration(
          { _tag: "sub", id: 1, fork: call1.uuid },
          Core.ToolExtensionKit.toRepresentation(secondKit),
        ),
        response(secondKit, 1, call({ version: "1", b: 2 }, "call-2")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { version: "1", a: "one" }],
      [1, { version: "1", b: 2 }],
    ]);
  });

  it("changes the toolkit a session uses from a resume onward", async () => {
    const before = echo({ a: Schema.String });
    const after = echo({ b: Schema.Finite });

    const first = response(
      Core.ToolExtensionKit.make(before),
      0,
      call({ version: "1", a: "one" }, "call-1"),
    );

    const store = await program(
      write(kits(Core.ToolExtensionKit.make(before)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.ToolExtensionKit.toRepresentation(Core.ToolExtensionKit.make(before)),
        ),
        first,
        declaration(
          { _tag: "resume", id: first.sessionId },
          Core.ToolExtensionKit.toRepresentation(Core.ToolExtensionKit.make(after)),
        ),
        response(Core.ToolExtensionKit.make(after), 0, call({ version: "1", b: 2 }, "call-2")),
      ]),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { version: "1", a: "one" }],
      [0, { version: "1", b: 2 }],
    ]);
  });

  it("decodes a fork with the toolkit of the session it continues", async () => {
    const writer = echo({ a: Schema.String });
    const kit = kits(Core.ToolExtensionKit.make(writer));

    const store = await program(
      Effect.gen(function* () {
        const producer = yield* Core.Produce.Producer.make(kit, { name: "main" });

        yield* producer.produceResponse({ response: call({ version: "1", a: "one" }, "call-1") });
        const fork = yield* producer.fork({ name: "fork" });

        yield* fork.produceResponse({ response: call({ version: "1", a: "two" }, "call-2") });
        yield* producer.end;

        const store = yield* Core.TrajectoryStore.make();

        yield* store
          .set(kit)("trajectory", yield* producer.stream)
          .pipe(Effect.asVoid);

        return store;
      }),
    );

    const parts = await program(decode(store, Core.ExtensionKits.empty));

    expect(toolCalls(parts)).toEqual([
      [0, { version: "1", a: "one" }],
      [1, { version: "1", a: "two" }],
    ]);
  });

  it("keeps the schema the reader declares for a tool the file states", async () => {
    const writer = echo({ a: Schema.String });
    const reader = echo({ a: Schema.String, extra: Schema.String });

    const store = await program(
      write(kits(Core.ToolExtensionKit.make(writer)), [
        declaration(
          { _tag: "main", id: 0 },
          Core.ToolExtensionKit.toRepresentation(Core.ToolExtensionKit.make(writer)),
        ),
        response(Core.ToolExtensionKit.make(writer), 0, call({ version: "1", a: "one" }, "call-1")),
      ]),
    );

    const exit = await program(
      Effect.exit(decode(store, kits(Core.ToolExtensionKit.make(reader)))),
    );

    expect(exit._tag).toBe("Failure");
  });
});
