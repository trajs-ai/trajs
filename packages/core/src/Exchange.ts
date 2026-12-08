import { BytesLayout } from "@trajs/bytes";
import { Digest } from "@trajs/utils";
import { Array as Arr, ByteSize, Data, Effect, Match, Schema, Stream } from "effect";
import * as CryptoError from "effect/crypto/CryptoError";
import * as Pull from "effect/Pull";

import * as Extkits from "#/Extkits.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as SchemaBinary from "#/SchemaBinary.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export type ResponsePartMetaEncoded = Readonly<{
  _tag: "Response";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const ResponsePartMeta = Schema.TaggedStruct("Response", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
}) satisfies Schema.Codec<Session.ResponsePartMeta, ResponsePartMetaEncoded>;

export type MetricPartMetaEncoded = Readonly<{
  _tag: "Metric";
  uuid: Uint8Array;
  timestamp: number;
  startTimestamp?: number;
  attach?: readonly [Uint8Array, ...Array<Uint8Array>];
}>;

export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: UuidFromByte,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
}) satisfies Schema.Codec<Session.MetricPartMeta, MetricPartMetaEncoded>;

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: Uint8Array;
  sessionId?: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: UuidFromByte,
  sessionId: Schema.optional(Schema.Finite),
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
}) satisfies Schema.Codec<Session.EventPartMeta, EventPartMetaEncoded>;

export type MainSessionMetaEncoded = Readonly<{
  _tag: "main";
  id: typeof Trajectory.mainSessionId;
}>;

export const MainSessionMeta: Schema.Codec<Trajectory.MainSessionMeta, MainSessionMetaEncoded> =
  Schema.TaggedStruct("main", {
    id: Schema.Literal(Trajectory.mainSessionId),
  });

export type SubSessionMetaEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
}>;

export const SubSessionMeta: Schema.Codec<Trajectory.SubSessionMeta, SubSessionMetaEncoded> =
  Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
  });

export type ResumeSessionMetaEncoded = Readonly<{
  _tag: "resume";
  resume: Uint8Array;
}>;

export const ResumeSessionMeta: Schema.Codec<
  Trajectory.ResumeSessionMeta,
  ResumeSessionMetaEncoded
> = Schema.TaggedStruct("resume", {
  resume: UuidFromByte,
});

export type SessionPartMetaEncoded = Readonly<{
  _tag: "Session";
  uuid: Uint8Array;
  session: MainSessionMetaEncoded | SubSessionMetaEncoded | ResumeSessionMetaEncoded;
}>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: UuidFromByte,
  session: Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]),
}) satisfies Schema.Codec<Trajectory.SessionPartMeta, SessionPartMetaEncoded>;

export const PartMeta = Schema.Union([
  ResponsePartMeta,
  MetricPartMeta,
  EventPartMeta,
  SessionPartMeta,
]);

export type PartMeta = Schema.Schema.Type<typeof PartMeta>;

export const PartMetaArray = Schema.Array(PartMeta);

export type PartMetaArray = Schema.Schema.Type<typeof PartMetaArray>;

export const PartBody = <Extkits extends Extkits.Any>({
  toolkit,
  eventExtkit,
  metricExtkit,
  extraExtkit,
}: Extkits) =>
  Schema.Union([
    Session.ResponsePartBody({ toolkit, extraExtkit }),
    Session.MetricPartBody({ metricExtkit }),
    Session.EventPartBody({ eventExtkit }),
    Trajectory.SessionPartBody(extraExtkit),
  ]);

export type PartBody<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof PartBody<Extkits>>
>;

export type PartBodyEncoded = Schema.Codec.Encoded<PartBody<Extkits.Any>>;

export const ResponsePart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>,
  ResponsePartMetaEncoded & Session.ResponsePartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...Session.ResponsePartBody<Extkits["toolkit"], Extkits["extraExtkit"]>({
      toolkit: extkits.toolkit,
      extraExtkit: extkits.extraExtkit,
    }).fields,
  });

export const MetricPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.MetricPart<Extkits["metricExtkit"]>,
  MetricPartMetaEncoded & Session.MetricPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...Session.MetricPartBody<Extkits["metricExtkit"]>({ metricExtkit: extkits.metricExtkit })
      .fields,
  });

export const EventPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.EventPart<Extkits["eventExtkit"]>,
  EventPartMetaEncoded & Session.EventPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...Session.EventPartBody<Extkits["eventExtkit"]>({ eventExtkit: extkits.eventExtkit }).fields,
  });

export const SessionPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Trajectory.SessionPart<Extkits["extraExtkit"]>,
  SessionPartMetaEncoded & Trajectory.SessionPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...Trajectory.SessionPartBody<Extkits["extraExtkit"]>(extkits.extraExtkit).fields,
  });

// A chunk and a footer state a digest at one width, so the format fixes the
// width to the algorithm it is read with.
// TODO: read the width from the format, once the format states the digest
// algorithm, so that an algorithm of another width can be written.
export const DigestLen = Digest.md5.outputLength;

export const Chunk = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  len: BytesLayout.Uint32,
  partBodies: BytesLayout.Bytes("len"),
  compression: BytesLayout.Uint8,
  digest: BytesLayout.Bytes(DigestLen),
});

export type Chunk = Schema.Schema.Type<typeof Chunk>;

export const ChunkCodec: Schema.Codec<Chunk, Uint8Array> = BytesLayout.toCodec(Chunk);

export const ChunkEntry = BytesLayout.Struct({
  len: BytesLayout.Uint32,
  count: BytesLayout.Uint32,
});

export type ChunkEntry = Schema.Schema.Type<typeof ChunkEntry>;

export const ChunkEntryCodec: Schema.Codec<ChunkEntry, Uint8Array> =
  BytesLayout.toCodec(ChunkEntry);

export const Footer = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  chunkCount: BytesLayout.Uint32,
  chunks: BytesLayout.Array(ChunkEntry, "chunkCount"),
  metas: BytesLayout.SchemaField(PartMetaArray),
  digest: BytesLayout.Bytes(DigestLen),
});

export type Footer = Schema.Schema.Type<typeof Footer>;

export const FooterCodec: Schema.Codec<Footer, Uint8Array> = BytesLayout.toCodec(Footer);

const eofMagic = Uint8Array.of(0x76, 0x89);

export const Eof = BytesLayout.Struct({
  footerLen: BytesLayout.Uint32,
  magic: BytesLayout.Literal(eofMagic),
});

export type Eof = Schema.Schema.Type<typeof Eof>;

export const EofCodec: Schema.Codec<Eof, Uint8Array> = BytesLayout.toCodec(Eof);

export const EofLen = 6;

// The stream ends by failing with this value, so a consumer catches it the way
// it catches any other stated error.
export class End extends Data.TaggedError("End")<{
  readonly footer: Footer;
  readonly eof: Eof;
}> {}

export interface EncodeOptions {
  chunkSize?: ByteSize.ByteSize;
  digestAlgorithm?: Digest.Algorithm;
}

// The encoder writes the parts as they are, so a chunk states no compression.
const compressionNone = 0;

const concatBytes = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return bytes;
};

const uint32 = (bytes: Uint8Array): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

export const encode =
  <Extkits extends Extkits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.TrajectoryStream<Extkits, E, R>,
    { chunkSize = ByteSize.mebibytes(4), digestAlgorithm = Digest.md5 }: EncodeOptions = {},
  ): Stream.Stream<
    Chunk,
    TrajectoryError | E | End | CryptoError.CryptoError | Schema.SchemaError,
    R | Extkits.EncodingServices<Extkits> | Digest.Digest
  > => {
    const capacity = Math.max(1, ByteSize.toNumberUnsafe(chunkSize));
    const metaCodec = SchemaBinary.toCodec(PartMetaArray);

    // A body carries no tag of its own, so it reads back with the schema its
    // meta states.
    const bodyCodecs = {
      Response: SchemaBinary.toCodec(
        Session.ResponsePartBody({ toolkit: extkits.toolkit, extraExtkit: extkits.extraExtkit }),
      ),
      Metric: SchemaBinary.toCodec(Session.MetricPartBody({ metricExtkit: extkits.metricExtkit })),
      Event: SchemaBinary.toCodec(Session.EventPartBody({ eventExtkit: extkits.eventExtkit })),
      Session: SchemaBinary.toCodec(Trajectory.SessionPartBody(extkits.extraExtkit)),
    } as const;

    const encodeBody = (
      part: Trajectory.TrajectoryPart<Extkits>,
    ): Effect.Effect<Uint8Array, Schema.SchemaError, Extkits.EncodingServices<Extkits>> =>
      Match.value(part).pipe(
        Match.tag("Response", (part) => Schema.encodeEffect(bodyCodecs.Response)(part)),
        Match.tag("Metric", (part) => Schema.encodeEffect(bodyCodecs.Metric)(part)),
        Match.tag("Event", (part) => Schema.encodeEffect(bodyCodecs.Event)(part)),
        Match.tag("Session", (part) => Schema.encodeEffect(bodyCodecs.Session)(part)),
        Match.exhaustive,
      );

    return Stream.transformPull(stream, (pull) => {
      if (digestAlgorithm.outputLength !== DigestLen) {
        return Effect.die(
          new RangeError(
            `A chunk states a ${DigestLen}-byte digest, and ${digestAlgorithm.name} reads ${digestAlgorithm.outputLength}`,
          ),
        );
      }

      const checksumOf = (bytes: Uint8Array) =>
        Digest.Digest.use((service) => service.digest(Digest.crc32, bytes)).pipe(
          Effect.map(uint32),
        );

      let chain: Uint8Array | undefined;
      const buffered: Array<Uint8Array> = [];
      let bufferedBytes = 0;
      let bufferedParts = 0;
      let batch: ReadonlyArray<Trajectory.TrajectoryPart<Extkits>> = [];
      let index = 0;
      let ended = false;
      const partMetas: Array<PartMeta> = [];
      const entries: Array<ChunkEntry> = [];

      // The chain starts at the digest of no bytes, so a trajectory of no parts
      // states a digest too.
      const chainHead = () =>
        chain === undefined
          ? Digest.Digest.use((service) => service.digest(digestAlgorithm, new Uint8Array(0)))
          : Effect.succeed(chain);

      // A link reads the digests of every body before it, so a chunk that moves
      // or goes missing breaks the link of the chunk after it.
      const link = (partBodies: Uint8Array) =>
        Effect.gen(function* () {
          const previous = yield* chainHead();
          const hasher = yield* Digest.Digest.use((service) => service.hasher(digestAlgorithm));

          yield* hasher.update(previous);
          yield* hasher.update(partBodies);

          const digest = yield* hasher.digest;

          chain = digest;

          return digest;
        });

      const flush: Effect.Effect<Chunk, CryptoError.CryptoError, Digest.Digest> = Effect.gen(
        function* () {
          const partBodies = concatBytes(buffered);
          const crc = yield* checksumOf(partBodies);
          const digest = yield* link(partBodies);

          entries.push({ len: partBodies.length, count: bufferedParts });
          buffered.length = 0;
          bufferedBytes = 0;
          bufferedParts = 0;

          return {
            crc,
            len: partBodies.length,
            partBodies,
            compression: compressionNone,
            digest,
          } satisfies Chunk;
        },
      );

      const end: Effect.Effect<End, CryptoError.CryptoError | Schema.SchemaError, Digest.Digest> =
        Effect.gen(function* () {
          const metaBytes = yield* Schema.encodeEffect(metaCodec)(partMetas);

          const entryBytes = yield* Effect.forEach(entries, (entry) =>
            Schema.encodeEffect(ChunkEntryCodec)(entry),
          );

          const crc = yield* checksumOf(concatBytes([...entryBytes, metaBytes]));
          const digest = yield* chainHead();

          const footer = {
            crc,
            chunkCount: entries.length,
            chunks: entries,
            metas: partMetas,
            digest,
          } satisfies Footer;

          const footerLen = (yield* Schema.encodeEffect(FooterCodec)(footer)).length;

          return new End({ footer, eof: { footerLen, magic: eofMagic.slice() } });
        });

      const take = (
        part: Trajectory.TrajectoryPart<Extkits>,
      ): Effect.Effect<
        Chunk | undefined,
        CryptoError.CryptoError | Schema.SchemaError,
        Extkits.EncodingServices<Extkits>
      > =>
        Effect.gen(function* () {
          const body = yield* encodeBody(part);

          const meta = yield* Schema.encodeEffect(PartMeta)(part).pipe(
            Effect.flatMap(Schema.decodeEffect(PartMeta)),
          );

          partMetas.push(meta);

          if (bufferedParts > 0 && bufferedBytes + body.length > capacity) {
            const chunk = yield* flush;

            buffered.push(body);
            bufferedBytes = body.length;
            bufferedParts = 1;

            return chunk;
          }

          buffered.push(body);
          bufferedBytes += body.length;
          bufferedParts += 1;

          return undefined;
        });

      const loop = (): Effect.Effect<
        Arr.NonEmptyReadonlyArray<Chunk>,
        TrajectoryError | E | End | CryptoError.CryptoError | Schema.SchemaError,
        R | Extkits.EncodingServices<Extkits> | Digest.Digest
      > =>
        Effect.suspend(() => {
          if (index < batch.length) {
            const part = batch[index];

            index += 1;

            return take(part).pipe(
              Effect.flatMap((chunk) =>
                chunk === undefined ? loop() : Effect.succeed([chunk] as const),
              ),
            );
          }

          batch = [];
          index = 0;

          if (!ended) {
            return pull.pipe(
              Effect.flatMap((parts) =>
                Effect.sync(() => {
                  batch = parts;
                  index = 0;
                }).pipe(Effect.andThen(loop())),
              ),
              Pull.catchDone(() =>
                Effect.sync(() => {
                  ended = true;
                }).pipe(Effect.andThen(loop())),
              ),
            );
          }

          // The last chunk is written before the footer and the eof that close
          // the trajectory.
          if (bufferedParts > 0) {
            return flush.pipe(Effect.map((chunk) => [chunk] as const));
          }

          return end.pipe(Effect.flatMap((value) => Effect.fail(value)));
        });

      return Effect.succeed(loop());
    });
  };
