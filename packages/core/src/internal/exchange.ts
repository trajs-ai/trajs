import { Bytes } from "@trajs/bytes";
import { frameLength } from "@trajs/bytes/SchemaBinary";
import { Compress, Digest } from "@trajs/utils";
import {
  Bytes as ByteArray,
  ByteSize,
  Effect,
  Match,
  Option,
  Predicate,
  Result,
  Schema,
  SchemaIssue,
  Stream,
} from "effect";
import * as SchemaBinary from "effect/encoding/SchemaBinary";

import * as Event from "#/Event.ts";
import type * as Exchange from "#/Exchange.ts";
import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as SessionToolkits from "#/internal/toolkits.ts";
import * as Session from "#/Session.ts";
import type * as Tool from "#/Tool.ts";
import * as Toolkit from "#/Toolkit.ts";
import * as Trajectory from "#/Trajectory.ts";

const checksum = (bytes: Uint8Array) =>
  Digest.Digest.use((service) => service.digest(Digest.crc32, bytes)).pipe(
    Effect.map((crc) => new DataView(crc.buffer, crc.byteOffset, crc.byteLength).getUint32(0)),
  );

const invalidFileError = (message: string) =>
  new Schema.SchemaError(new SchemaIssue.InvalidValue({ message }));

const invalidFile = (message: string) => Effect.fail(invalidFileError(message));

const encodeBinary = <Codec extends Schema.Constraint>(schema: Codec) =>
  Schema.encodeEffect(SchemaBinary.toCodec(schema));

// A session states the toolkit it wrote with, so its parts encode with the
// schema that toolkit holds.
const makeBodyEncoder = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  sessions: SessionToolkits.Toolkits,
) => {
  const codecOf = once((declared: Record<string, Tool.Any>) => {
    // SAFETY: the session's toolkit holds every tool the writer's toolkit does, so
    // the schema it compiles covers the parts the writer's type names.
    const writer = {
      ...extkits,
      toolkit: Toolkit.make(...Object.values({ ...extkits.toolkit.tools, ...declared })),
    } as Extkits;

    return encodeBinary(Session.ResponsePartBody<Extkits["toolkit"], Extkits["extra"]>(writer));
  });

  // A resume amends a session the writer already encoded parts of, so the codec
  // follows the toolkit the session uses rather than the session alone.
  const responseOf = (sessionId: number) => codecOf(sessions.tools(sessionId));

  return Match.typeTags<
    Trajectory.TrajectoryPart<Extkits>,
    Effect.Effect<Uint8Array, Schema.SchemaError, ExtensionKits.EncodingServices<Extkits>>
  >()({
    Response: (part) =>
      Effect.try({
        try: () => responseOf(part.sessionId),
        catch: () => invalidFileError("Unreadable toolkit representation"),
      }).pipe(Effect.flatMap((encode) => encode(part))),
    Metric: encodeBinary(Session.MetricPartBody(extkits)),
    Event: encodeBinary(Session.EventPartBody(extkits)),
    Session: encodeBinary(Trajectory.SessionPartBody(extkits.extra)),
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

      // The CRC covers the fields before the digest, not the crc field itself.
      footer.crc = yield* checksum(
        bytes.subarray(Uint32Array.BYTES_PER_ELEMENT, -footer.digestLen),
      );

      return yield* new format.End({
        footer,
        eof: { footerLen: bytes.length, magic: eofMagic.slice() },
      });
    });

  return <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
    <E, R>(
      stream: Trajectory.TrajectoryStream<Extkits, E, R>,
      { compressionAlgorithm, digestAlgorithm = Digest.md5 }: Exchange.EncodeOptions = {},
    ) => {
      const sessions = SessionToolkits.make();
      const encodeBody = makeBodyEncoder(extkits, sessions);
      const codec = compressionAlgorithm ?? Compress.none;

      return Effect.gen(function* () {
        const hasher = yield* Digest.Digest.use((service) => service.hasher(digestAlgorithm));
        const metas: Array<Exchange.PartMeta> = [];
        const owners: Owners = new Map();

        const encoded = Stream.mapEffect(stream, (part) =>
          Effect.gen(function* () {
            resolve(sessions, owners, part);

            const body = yield* encodeBody(part);
            // The round trip strips the body fields before the footer retains the meta.
            metas.push(yield* encodeMeta(part).pipe(Effect.flatMap(decodeMeta)));

            return body;
          }),
        );

        // The digest names the bytes as stored, so a reader verifies it before it
        // decompresses.
        const compressed = Compress.compressStream(codec)(encoded);
        const bodies = Stream.tap(compressed, (bytes) => hasher.update(bytes));

        // The footer states the digest of every body byte, so it is read once the
        // bodies end.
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

// Bodies arrive in chunks, so a body spans several of them and its bytes are
// kept until it is complete.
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
  Schema.decodeUnknownEffect(SchemaBinary.toCodec(schema));

// A session reuses one toolkit record, so its codec compiles once rather than
// per part.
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

// A part belongs to the session that wrote it, and a metric to the sessions of
// the parts it attaches to. A declaration continues an earlier part, so it
// resolves the session it names before it states the toolkit that session uses
// from that part on.
type Owners = Map<string, ReadonlyArray<number>>;

const resolve = <Extkits extends ExtensionKits.Any>(
  sessions: SessionToolkits.Toolkits,
  owners: Owners,
  part: Trajectory.TrajectoryPart<Extkits>,
): void =>
  Match.value(part).pipe(
    Match.tag("Response", "Event", (part) => {
      owners.set(part.uuid, [part.sessionId]);
    }),
    Match.tag("Metric", (part) => {
      owners.set(part.uuid, [
        ...new Set((part.attach ?? []).flatMap((uuid) => owners.get(uuid) ?? [])),
      ]);
    }),
    Match.tag("Session", (part) => {
      owners.set(
        part.uuid,
        Predicate.isTagged(part.session, "resume")
          ? (owners.get(part.session.resume) ?? [])
          : [part.session.id],
      );

      sessions.declare(part.session, part.toolkitPatch, (uuid) => owners.get(uuid) ?? []);
    }),
    Match.exhaustive,
  );

const makeBodyDecoder = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  sessions: SessionToolkits.Toolkits,
) => {
  // A tool the reader declares keeps the schema the reader states for it, and the
  // file states the tools the reader leaves out.
  const codecOf = once((declared: Record<string, Tool.Any>) => {
    // SAFETY: the resolved toolkit holds every tool the reader's toolkit does, so
    // the schema it compiles covers the parts the reader's type names. The tools
    // the session states only reach the reader as a call that carries no parameter
    // type, which the response schema already holds.
    const session = {
      ...extkits,
      toolkit: Toolkit.make(...Object.values({ ...declared, ...extkits.toolkit.tools })),
    } as Extkits;

    return decodeBinary(Session.ResponsePartBody<Extkits["toolkit"], Extkits["extra"]>(session));
  });

  // A resume amends a session the reader already decoded parts of, so the codec
  // follows the toolkit the session uses rather than the session alone.
  const responseOf = (sessionId: number) => codecOf(sessions.tools(sessionId));

  const metric = decodeBinary(Session.MetricPartBody<Extkits["metric"]>(extkits));
  const event = decodeBinary(Session.EventPartBody<Extkits["event"]>(extkits));

  const session = decodeBinary(Trajectory.SessionPartBody<Extkits["extra"]>(extkits.extra));

  // A tag the reader does not declare reaches it only through the footer, so the
  // member of such a part is rebuilt around that tag. The rebuilt member keeps
  // the union frame of the body and holds the fields outside the extension's
  // data.
  const { prompt, patch } = Event.UnknownEvent.fields;

  const unreadEvent = once((tag: string) =>
    decodeBinary(
      Schema.Struct({ event: Schema.Union([Schema.TaggedStruct(tag, { prompt, patch })]) }),
    ),
  );

  const unreadMetric = once((tag: string) =>
    decodeBinary(Schema.Struct({ metric: Schema.Union([Schema.TaggedStruct(tag, {})]) })),
  );

  return Match.fn((_frame: Uint8Array, meta: Exchange.PartMeta) => meta).pipe(
    Match.tagsExhaustive({
      Response: (meta, frame) =>
        Effect.try({
          try: () => responseOf(meta.sessionId),
          catch: () => invalidFileError("Unreadable toolkit representation"),
        }).pipe(
          Effect.flatMap((decode) => decode(frame)),
          Effect.map((body) => ({ ...meta, ...body })),
        ),
      Metric: (meta, frame) =>
        extkits.metric.exts[meta.extTag] === undefined
          ? unreadMetric(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body })))
          : metric(frame).pipe(
              Effect.flatMap((body) =>
                body.metric._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Metric body disagrees with its footer metadata"),
              ),
            ),
      Event: (meta, frame) =>
        extkits.event.exts[meta.extTag] === undefined
          ? unreadEvent(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body })))
          : event(frame).pipe(
              Effect.flatMap((body) =>
                body.event._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Event body disagrees with its footer metadata"),
              ),
            ),
      Session: (meta, frame) => session(frame).pipe(Effect.map((body) => ({ ...meta, ...body }))),
    }),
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

      // The CRC covers the fields before the digest, not the crc field itself.
      const payload = bytes.subarray(Uint32Array.BYTES_PER_ELEMENT, -footer.digestLen);

      if ((yield* checksum(payload)) !== footer.crc)
        return yield* invalidFile("Invalid footer CRC");
      // The compression algorithm, digest algorithm and digest length precede
      // the metas.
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
        const owners: Owners = new Map();
        const sessions = SessionToolkits.make();

        // A declaration states its toolkit in its body, so a session resolves as
        // its declaration decodes.
        const decodeBody = makeBodyDecoder(extkits, sessions);

        // The parts are what the reader consumes, so they are the value the
        // footer states them with.
        const stream = Effect.gen(function* () {
          const hasher = yield* Digest.Digest.use((service) => service.hasher(algorithm));

          const state: BodyBuffer & { index: number } = {
            bytes: new Uint8Array(0),
            filled: 0,
            index: 0,
          };

          // The digest names the bytes as stored, so it is checked before a body
          // is decompressed.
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
                const parts: Array<Trajectory.TrajectoryPart<Extkits>> = [];
                let offset = 0;

                while (offset < state.filled) {
                  const size = frameLength(state.bytes.subarray(0, state.filled), offset);

                  if (Result.isFailure(size)) break;
                  const meta = metas[state.index];

                  if (meta === undefined)
                    return yield* invalidFile("Part bodies disagree with footer metadata");
                  const frame = state.bytes.slice(offset, offset + size.success);
                  const part = yield* decodeBody(frame, meta);

                  resolve(sessions, owners, part);
                  parts.push(part);
                  state.index++;
                  offset += size.success;
                }

                dropBody(state, offset);

                return [state, parts] as const;
              }),
          );

          // A body left unfinished, a count that disagrees with the footer, and a
          // digest of other bytes all state a truncated or corrupt exchange.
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
