import { Digest } from "@trajs/utils";
import { ByteSize, Effect, Match, Predicate, Schema, Stream } from "effect";

import type * as Exchange from "#/Exchange.ts";
import type * as Extkits from "#/Extkits.ts";
import * as SchemaBinary from "#/SchemaBinary.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

function bodyBytes(bodies: ReadonlyArray<Uint8Array>, length: number): Uint8Array {
  if (bodies.length === 1) return bodies[0];

  const bytes = new Uint8Array(length);
  let offset = 0;

  for (const body of bodies) {
    bytes.set(body, offset);
    offset += body.length;
  }

  return bytes;
}

const checksum = (bytes: Uint8Array) =>
  Digest.Digest.use((service) => service.digest(Digest.crc32, bytes)).pipe(
    Effect.map((crc) => new DataView(crc.buffer, crc.byteOffset, crc.byteLength).getUint32(0)),
  );

const encodeBinary = <S extends Schema.Constraint>(schema: S) =>
  Schema.encodeEffect(SchemaBinary.toCodec(schema));

// The encoder writes the parts as they are, so a chunk states no compression.
const compressionNone = 0;

const makeBodyEncoder = <K extends Extkits.Any>(extkits: K) =>
  Match.typeTags<
    Trajectory.TrajectoryPart<K>,
    Effect.Effect<Uint8Array, Schema.SchemaError, Extkits.EncodingServices<K>>
  >()({
    Response: encodeBinary(Session.ResponsePartBody(extkits)),
    Metric: encodeBinary(Session.MetricPartBody(extkits)),
    Event: encodeBinary(Session.EventPartBody(extkits)),
    Session: encodeBinary(Trajectory.SessionPartBody(extkits.extraExtkit)),
  });

export const makeEncoder = (
  format: Pick<typeof Exchange, "PartMeta" | "FooterCodec" | "DigestLen" | "End">,
  eofMagic: Uint8Array,
) => {
  const encodeMeta = Schema.encodeEffect(format.PartMeta);
  const decodeMeta = Schema.decodeEffect(format.PartMeta);
  const encodeFooter = Schema.encodeEffect(format.FooterCodec);

  const end = (
    chunks: Array<Exchange.ChunkEntry>,
    metas: Array<Exchange.PartMeta>,
    digest: Uint8Array,
  ) =>
    Effect.gen(function* () {
      const footer = { crc: 0, chunkCount: chunks.length, chunks, metas, digest };
      const bytes = yield* encodeFooter(footer);

      // The CRC covers the chunk entries and metas, not the two uint32 fields or the digest.
      footer.crc = yield* checksum(
        bytes.subarray(2 * Uint32Array.BYTES_PER_ELEMENT, -format.DigestLen),
      );

      return yield* new format.End({
        footer,
        eof: { footerLen: bytes.length, magic: eofMagic.slice() },
      });
    });

  return <K extends Extkits.Any>(extkits: K) =>
    <E, R>(
      stream: Trajectory.TrajectoryStream<K, E, R>,
      {
        chunkSize = ByteSize.mebibytes(4),
        digestAlgorithm = Digest.md5,
      }: Exchange.EncodeOptions = {},
    ) => {
      const encodeBody = makeBodyEncoder(extkits);
      const capacity = Math.max(1, ByteSize.toNumberUnsafe(chunkSize));

      if (digestAlgorithm.outputLength !== format.DigestLen) {
        return Stream.die(
          new RangeError(
            `A chunk states a ${format.DigestLen}-byte digest, and ${digestAlgorithm.name} reads ${digestAlgorithm.outputLength}`,
          ),
        );
      }

      return Stream.suspend(() => {
        const metas: Array<Exchange.PartMeta> = [];
        const chunks: Array<Exchange.ChunkEntry> = [];
        const bodies: Array<Uint8Array> = [];
        let bufferedBytes = 0;
        let digest: Uint8Array | undefined;

        // The chain starts at the digest of no bytes, so a trajectory of no parts states one too.
        const chainHead = Effect.suspend(() =>
          digest === undefined
            ? Digest.Digest.use((service) => service.digest(digestAlgorithm, new Uint8Array(0)))
            : Effect.succeed(digest),
        );

        const flush = Effect.gen(function* () {
          const partBodies = bodyBytes(bodies, bufferedBytes);
          const count = bodies.length;
          bodies.length = 0;
          bufferedBytes = 0;

          const crc = yield* checksum(partBodies);
          const previous = yield* chainHead;
          const hasher = yield* Digest.Digest.use((service) => service.hasher(digestAlgorithm));

          // A link covers the previous digest, so a chunk that moves breaks the link after it.
          yield* hasher.update(previous);
          yield* hasher.update(partBodies);
          digest = yield* hasher.digest;

          const len = partBodies.length;
          chunks.push({ len, count });

          return {
            crc,
            len,
            partBodies,
            compression: compressionNone,
            digest,
          } satisfies Exchange.Chunk;
        });

        const lastChunk = Stream.suspend(() =>
          bodies.length > 0 ? Stream.fromEffect(flush) : Stream.empty,
        );

        const footer = chainHead.pipe(
          Effect.flatMap((head) => end(chunks, metas, head)),
          Stream.fromEffect,
        );

        return stream.pipe(
          Stream.mapEffect((part) =>
            Effect.gen(function* () {
              const body = yield* encodeBody(part);
              // The round trip strips the body fields before the footer retains the meta.
              const meta = yield* encodeMeta(part).pipe(Effect.flatMap(decodeMeta));
              metas.push(meta);

              const chunk =
                bodies.length > 0 && bufferedBytes + body.length > capacity
                  ? yield* flush
                  : undefined;

              bodies.push(body);
              bufferedBytes += body.length;

              return chunk;
            }),
          ),
          Stream.filter(Predicate.isNotUndefined),
          Stream.concat(lastChunk),
          Stream.concat(footer),
        );
      });
    };
};
