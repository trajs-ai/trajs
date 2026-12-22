import { Bytes } from "@trajs/bytes";
import { frameLength } from "@trajs/bytes/SchemaBinary";
import { Compress, Crc32, Digest } from "@trajs/utils";
import {
  Bytes as ByteArray,
  ByteSize,
  Effect,
  Match,
  Option,
  Result,
  Schema,
  SchemaIssue,
  Stream,
} from "effect";
import * as SchemaBinary from "effect/encoding/SchemaBinary";

import * as EventExtension from "#/EventExtension.ts";
import type * as Exchange from "#/Exchange.ts";
import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as SessionToolkits from "#/internal/toolkits.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";
import * as TrajectoryStream from "#/TrajectoryStream.ts";

const invalidFileError = (message: string) =>
  new Schema.SchemaError(new SchemaIssue.InvalidValue({ message }));

const invalidFile = (message: string) => Effect.fail(invalidFileError(message));

const encodeBinary = <Codec extends Schema.Constraint>(schema: Codec) =>
  // SAFETY: `toCodec` keeps the schema's Type and EncodingServices, so the
  // encoder's parameters are exactly its value and service channels.
  Schema.encodeEffect(SchemaBinary.toCodec(schema)) as (
    value: Codec["Type"],
  ) => Effect.Effect<Uint8Array, Schema.SchemaError, Codec["EncodingServices"]>;

const once = <Key, Value>(build: (key: Key) => Value) => {
  const built = new Map<Key, Value>();

  return (key: Key): Value => {
    const cached = built.get(key);

    if (cached !== undefined) return cached;
    const value = build(key);
    built.set(key, value);

    return value;
  };
};

const makeBodyEncoder = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  sessions: SessionToolkits.Toolkits,
) => {
  const codecOf = once((declared: ToolExtensionKit.Any) => {
    // SAFETY: the session's kit contains the writer's, so its schema covers the typed parts.
    const writer = {
      ...extkits,
      tool: ToolExtensionKit.merge(extkits.tool, declared),
    } as Extkits;

    return encodeBinary(
      SessionParts.ResponsePartBody<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
        toolkit: ToolExtensionKit.toToolkit(writer.tool),
        extra: writer.extra,
      }),
    );
  });

  const responseOf = (sessionId: number) => codecOf(sessions.kits(sessionId));

  return Match.typeTags<
    TrajectoryParts.TrajectoryParts<Extkits>,
    Effect.Effect<Uint8Array, Schema.SchemaError, ExtensionKits.EncodingServices<Extkits>>
  >()({
    Response: (part) =>
      Effect.try({
        try: () => responseOf(part.sessionId),
        catch: () => invalidFileError("Unreadable toolkit representation"),
      }).pipe(Effect.flatMap((encode) => encode(part))),
    Metric: encodeBinary(
      SessionParts.MetricPartBody<Extkits["metric"]>({ metric: extkits.metric }),
    ),
    Event: encodeBinary(SessionParts.EventPartBody<Extkits["event"]>({ event: extkits.event })),
    // SAFETY: the body schema covers the part's body fields; the extra record is generic.
    Session: encodeBinary(TrajectoryParts.SessionPartBody<Extkits["extra"]>(extkits.extra)) as any,
  });
};

export const makeEncoder = (
  format: Pick<
    typeof Exchange,
    "PartMeta" | "FooterCodec" | "End" | "CompressionAlgorithms" | "DigestAlgorithms"
  >,
  eofMagic: Uint8Array,
) => {
  const encodeMeta = Schema.encodeEffect(format.PartMeta);
  const decodeMeta = Schema.decodeEffect(format.PartMeta);
  const encodeFooter = Schema.encodeEffect(format.FooterCodec);

  const end = (
    compressionAlgorithm: Compress.Codec,
    digestAlgorithm: Digest.Algorithm,
    metas: Array<Exchange.PartMeta>,
    digest: Uint8Array,
  ) =>
    Effect.gen(function* () {
      const footer = {
        crc: 0,
        compressionAlgorithm: format.CompressionAlgorithms.indexOf(compressionAlgorithm),
        digestAlgorithm: format.DigestAlgorithms.findIndex(
          (algorithm) => algorithm.name === digestAlgorithm.name,
        ),
        digestLen: digest.length,
        metas,
        digest,
      };

      const bytes = yield* encodeFooter(footer);

      footer.crc = Crc32.compute(bytes.subarray(Uint32Array.BYTES_PER_ELEMENT, -footer.digestLen));

      return yield* new format.End({
        footer,
        eof: { footerLen: bytes.length, magic: eofMagic.slice() },
      });
    });

  return <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
    <E, R>(
      stream: TrajectoryStream.TrajectoryStream<Extkits, E, R>,
      { compressionAlgorithm, digestAlgorithm = Digest.md5 }: Exchange.EncodeOptions = {},
    ) => {
      const codec = compressionAlgorithm ?? Compress.none;

      return Effect.gen(function* () {
        const hasher = yield* Digest.Digest.use((service) => service.hasher(digestAlgorithm));
        const metas: Array<Exchange.PartMeta> = [];
        const sessions = SessionToolkits.make();
        const encodeBody = makeBodyEncoder(extkits, sessions);

        const encoded = Stream.mapEffect(stream, (part) =>
          Effect.gen(function* () {
            yield* sessions.resolve(part);

            const body = yield* encodeBody(part);
            metas.push(yield* encodeMeta(part).pipe(Effect.flatMap(decodeMeta)));

            return body;
          }),
        );

        const compressed = Compress.compressStream(codec)(encoded);
        const bodies = Stream.tap(compressed, (bytes) => hasher.update(bytes));

        const footer = Stream.fromEffect(
          hasher.digest.pipe(
            Effect.flatMap((digest) => end(codec, digestAlgorithm, metas, digest)),
          ),
        );

        return Stream.concat(bodies, footer);
      }).pipe(Stream.unwrap);
    };
};

const read = <E, R>(source: Bytes.Bytes<E, R>, position: bigint, length: number) =>
  Bytes.readExactly(source, length, { position }).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => invalidFile("Unexpected end of exchange file"),
        onSome: Effect.succeed,
      }),
    ),
  );

interface BodyBuffer {
  bytes: Uint8Array;
  filled: number;
}

const appendBody = (state: BodyBuffer, bytes: Uint8Array): void => {
  if (state.filled === 0) {
    state.bytes = bytes;
  } else if (state.filled + bytes.length > state.bytes.length) {
    const grown = new Uint8Array(Math.max(2 * state.bytes.length, state.filled + bytes.length));
    grown.set(state.bytes.subarray(0, state.filled));
    grown.set(bytes, state.filled);
    state.bytes = grown;
  } else {
    state.bytes.set(bytes, state.filled);
  }

  state.filled += bytes.length;
};

const dropBody = (state: BodyBuffer, count: number): void => {
  state.bytes.copyWithin(0, count, state.filled);
  state.filled -= count;
};

const decodeBinary = <Codec extends Schema.Constraint>(schema: Codec) =>
  // SAFETY: `toCodec` keeps the schema's Type and DecodingServices, so the
  // decoder's input is a frame and its service channel matches the schema.
  Schema.decodeUnknownEffect(SchemaBinary.toCodec(schema)) as (
    input: Uint8Array,
  ) => Effect.Effect<Codec["Type"], Schema.SchemaError, Codec["DecodingServices"]>;

const makeBodyDecoder = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  sessions: SessionToolkits.Toolkits,
) => {
  const metricTags = new Set<string>(extkits.metric.exts.map((extension) => extension.tag));
  const eventTags = new Set<string>(extkits.event.exts.map((extension) => extension.tag));

  const codecOf = once((declared: ToolExtensionKit.Any) => {
    // SAFETY: the reader's kit contains the session's, so its schema covers the typed parts.
    const session = {
      ...extkits,
      tool: ToolExtensionKit.merge(declared, extkits.tool),
    } as Extkits;

    return decodeBinary(
      SessionParts.ResponsePartBody<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
        toolkit: ToolExtensionKit.toToolkit(session.tool),
        extra: session.extra,
      }),
    );
  });

  const responseOf = (sessionId: number) => codecOf(sessions.kits(sessionId));

  const metric = decodeBinary(
    SessionParts.MetricPartBody<Extkits["metric"]>({ metric: extkits.metric }),
  );

  const event = decodeBinary(
    SessionParts.EventPartBody<Extkits["event"]>({ event: extkits.event }),
  );

  const session = decodeBinary(TrajectoryParts.SessionPartBody<Extkits["extra"]>(extkits.extra));

  const { prompt, patch } = EventExtension.UnknownEvent.fields;

  const unreadEvent = once((tag: string) =>
    decodeBinary(
      Schema.Struct({ event: Schema.Union([Schema.TaggedStruct(tag, { prompt, patch })]) }),
    ),
  );

  const unreadMetric = once((tag: string) =>
    decodeBinary(Schema.Struct({ metric: Schema.Union([Schema.TaggedStruct(tag, {})]) })),
  );

  return (
    frame: Uint8Array,
    meta: Exchange.PartMeta,
  ): Effect.Effect<
    TrajectoryParts.TrajectoryParts<Extkits>,
    Schema.SchemaError,
    ExtensionKits.DecodingServices<Extkits>
  > =>
    Match.value(meta).pipe(
      Match.tag("Response", (meta) =>
        Effect.try({
          try: () => responseOf(meta.sessionId),
          catch: () => invalidFileError("Unreadable toolkit representation"),
        }).pipe(
          Effect.flatMap((decode) => decode(frame)),
          Effect.map((body) => ({ ...meta, ...body })),
        ),
      ),
      Match.tag("Metric", (meta) =>
        metricTags.has(meta.extTag)
          ? metric(frame).pipe(
              Effect.flatMap((body) =>
                body.metric._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Metric body disagrees with its footer metadata"),
              ),
            )
          : unreadMetric(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body }))),
      ),
      Match.tag("Event", (meta) =>
        eventTags.has(meta.extTag)
          ? event(frame).pipe(
              Effect.flatMap((body) =>
                body.event._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Event body disagrees with its footer metadata"),
              ),
            )
          : unreadEvent(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body }))),
      ),
      Match.tag("Session", (meta) =>
        session(frame).pipe(Effect.map((body) => ({ ...meta, ...body }))),
      ),
      Match.exhaustive,
    );
};

export const makeDecoder = (
  format: Pick<
    typeof Exchange,
    "EofCodec" | "EofLen" | "FooterCodec" | "CompressionAlgorithms" | "DigestAlgorithms"
  >,
) => {
  const decodeEof = Schema.decodeEffect(format.EofCodec);
  const decodeFooter = Schema.decodeEffect(format.FooterCodec);

  const readFooter = <E, R>(source: Bytes.Bytes<E, R>) =>
    Effect.gen(function* () {
      const eofAt = ByteSize.toBigInt(yield* source.length) - BigInt(format.EofLen);

      if (eofAt < 0n) return yield* invalidFile("Missing exchange EOF");
      const eof = yield* read(source, eofAt, format.EofLen).pipe(Effect.flatMap(decodeEof));
      const footerAt = eofAt - BigInt(eof.footerLen);

      if (footerAt < 0n) return yield* invalidFile("Footer length exceeds file size");
      const bytes = yield* read(source, footerAt, eof.footerLen);
      const footer = yield* decodeFooter(bytes);
      const algorithm = format.DigestAlgorithms[footer.digestAlgorithm];
      const codec = format.CompressionAlgorithms[footer.compressionAlgorithm];

      if (algorithm === undefined)
        return yield* invalidFile(`Unsupported digest algorithm ${footer.digestAlgorithm}`);

      if (codec === undefined)
        return yield* invalidFile(
          `Unsupported compression algorithm ${footer.compressionAlgorithm}`,
        );

      if (algorithm.outputLength !== footer.digestLen)
        return yield* invalidFile("Digest length disagrees with its algorithm");

      const payload = bytes.subarray(Uint32Array.BYTES_PER_ELEMENT, -footer.digestLen);

      if (Crc32.compute(payload) !== footer.crc) return yield* invalidFile("Invalid footer CRC");
      const metasFrame = payload.subarray(3 * Uint8Array.BYTES_PER_ELEMENT);

      if ((yield* Effect.fromResult(frameLength(metasFrame))) !== metasFrame.length)
        return yield* invalidFile("Unexpected bytes after footer metadata");

      return { footer, footerAt, codec, algorithm };
    });

  return <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
    <E, R>(source: Bytes.Bytes<E, R>) =>
      Effect.gen(function* () {
        const { footer, footerAt, codec, algorithm } = yield* readFooter(source);
        const { metas } = footer;

        const stream = Effect.gen(function* () {
          const hasher = yield* Digest.Digest.use((service) => service.hasher(algorithm));
          const sessions = SessionToolkits.make();
          const decodeBody = makeBodyDecoder(extkits, sessions);

          const state: BodyBuffer & { index: number } = {
            bytes: new Uint8Array(0),
            filled: 0,
            index: 0,
          };

          const stored = Stream.tap(source.stream({ bytesToRead: footerAt }), (bytes) =>
            hasher.update(bytes),
          );

          const decompressed = Compress.decompressStream(codec)(stored);

          const frames = Stream.mapAccumEffect(
            decompressed,
            () => state,
            (state, bytes) =>
              Effect.gen(function* () {
                appendBody(state, bytes);
                const parts: Array<TrajectoryParts.TrajectoryParts<Extkits>> = [];
                let offset = 0;

                while (offset < state.filled) {
                  const size = frameLength(state.bytes.subarray(0, state.filled), offset);

                  if (Result.isFailure(size)) break;
                  const meta = metas[state.index];

                  if (meta === undefined)
                    return yield* invalidFile("Part bodies disagree with footer metadata");
                  const frame = state.bytes.slice(offset, offset + size.success);
                  const part = yield* decodeBody(frame, meta);

                  yield* sessions.resolve(part);
                  parts.push(part);
                  state.index++;
                  offset += size.success;
                }

                dropBody(state, offset);

                return [state, parts] as const;
              }),
          );

          const verified = Effect.suspend(() =>
            Effect.gen(function* () {
              if (state.filled !== 0 || state.index !== metas.length)
                return yield* invalidFile("Part bodies disagree with footer metadata");

              if (!ByteArray.Equivalence(yield* hasher.digest, footer.digest))
                return yield* invalidFile("Invalid exchange digest");
            }),
          );

          return Stream.concat(frames, Stream.fromEffect(verified).pipe(Stream.drain));
        }).pipe(Stream.unwrap);

        return Object.assign(stream, footer);
      });
};
