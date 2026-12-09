import { Bytes } from "@trajs/bytes";
import { frameLength, frameOffsets } from "@trajs/bytes/SchemaBinary";
import { Compress, Digest } from "@trajs/utils";
import {
  Array as Arr,
  Bytes as ByteArray,
  ByteSize,
  Cache,
  Effect,
  Equal,
  Exit,
  Match,
  Option,
  Predicate,
  Schema,
  SchemaIssue,
  Stream,
  Struct,
} from "effect";
import * as SchemaBinary from "effect/encoding/SchemaBinary";

import * as Event from "#/Event.ts";
import type * as Exchange from "#/Exchange.ts";
import type * as Extkits from "#/Extkits.ts";
import { FileTypeId } from "#/internal/file.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

const checksum = (bytes: Uint8Array) =>
  Digest.Digest.use((service) => service.digest(Digest.crc32, bytes)).pipe(
    Effect.map((crc) => new DataView(crc.buffer, crc.byteOffset, crc.byteLength).getUint32(0)),
  );

const chainDigest = (algorithm: Digest.Algorithm, previous: Uint8Array, bodies: Uint8Array) =>
  Effect.gen(function* () {
    const hasher = yield* Digest.Digest.use((service) => service.hasher(algorithm));
    yield* hasher.update(previous);
    yield* hasher.update(bodies);

    return yield* hasher.digest;
  });

const firstDigest = (algorithm: Digest.Algorithm) =>
  Digest.Digest.use((service) => service.digest(algorithm, new Uint8Array(0)));

const encodeBinary = <S extends Schema.Constraint>(schema: S) =>
  Schema.encodeEffect(SchemaBinary.toCodec(schema));

// A chunk states a compression by the index of the codec here, so an algorithm
// is appended, never inserted.
const compressions: ReadonlyArray<Compress.Codec> = [
  Compress.none,
  Compress.deflate,
  Compress.deflateRaw,
  Compress.gzip,
];

const compressionId = (codec: Compress.Codec): number => compressions.indexOf(codec);

const compressionOf = (id: number): Compress.Codec | undefined =>
  id < compressions.length ? compressions[id] : undefined;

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
        chunkSize = ByteSize.mebibytes(1),
        compression = Compress.none,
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
          digest === undefined ? firstDigest(digestAlgorithm) : Effect.succeed(digest),
        );

        const flush = Effect.gen(function* () {
          const body = bodies.length === 1 ? bodies[0] : ByteArray.concat(bodies);
          const count = bodies.length;
          bodies.length = 0;
          bufferedBytes = 0;

          // The digest names the parts, so it is read before compression. The
          // checksum states the block as stored, so a reader checks it before it
          // decompresses.
          const previous = yield* chainHead;
          digest = yield* chainDigest(digestAlgorithm, previous, body);

          const compressed = yield* Compress.compress(compression)(body);
          // A block that does not shrink is stored as it is.
          const codec = compressed.length < body.length ? compression : Compress.none;
          const partBodies = codec === Compress.none ? body : compressed;
          const crc = yield* checksum(partBodies);

          const len = partBodies.length;
          chunks.push({ len, count });

          return {
            crc,
            len,
            partBodies,
            compression: compressionId(codec),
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

const invalidFile = (message: string) =>
  Effect.fail(new Schema.SchemaError(new SchemaIssue.InvalidValue({ message })));

// A chunk states the compression its parts are stored in.
const partsOf = (compression: number, stored: Uint8Array) =>
  Effect.gen(function* () {
    const codec = compressionOf(compression);

    if (codec === undefined)
      return yield* invalidFile(`Unsupported chunk compression ${compression}`);

    return yield* Compress.decompress(codec)(stored);
  });

const read = <E, R>(source: Bytes.Bytes<E, R>, position: bigint, length: number) =>
  Bytes.readExactly(source, length, { position }).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => invalidFile("Unexpected end of exchange file"),
        onSome: Effect.succeed,
      }),
    ),
  );

interface IndexedChunk extends Exchange.ChunkEntry {
  readonly position: bigint;
  readonly first: number;
}

const chunkAt = (chunks: ReadonlyArray<IndexedChunk>, part: number) => {
  let low = 0;
  let high = chunks.length;

  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);

    if (chunks[mid].first + chunks[mid].count <= part) low = mid + 1;
    else high = mid;
  }

  return low;
};

const decodeBinary = <S extends Schema.Constraint>(schema: S) =>
  Schema.decodeUnknownEffect(SchemaBinary.toCodec(schema));

// A reader of many parts of one undeclared extension compiles that member once
// rather than per part.
const once = <A>(build: (tag: string) => A) => {
  const built = new Map<string, A>();

  return (tag: string): A => {
    const cached = built.get(tag);

    if (cached !== undefined) return cached;
    const value = build(tag);
    built.set(tag, value);

    return value;
  };
};

const makeBodyDecoder = <K extends Extkits.Any>(extkits: K) => {
  const response = decodeBinary(Session.ResponsePartBody<K["toolkit"], K["extraExtkit"]>(extkits));
  const metric = decodeBinary(Session.MetricPartBody<K["metricExtkit"]>(extkits));
  const event = decodeBinary(Session.EventPartBody<K["eventExtkit"]>(extkits));
  const session = decodeBinary(Trajectory.SessionPartBody<K["extraExtkit"]>(extkits.extraExtkit));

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
      Response: (meta, frame) => response(frame).pipe(Effect.map((body) => ({ ...meta, ...body }))),
      Metric: (meta, frame) =>
        extkits.metricExtkit.exts[meta.extTag] === undefined
          ? unreadMetric(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body })))
          : metric(frame).pipe(
              Effect.flatMap((body) =>
                body.metric._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Metric body disagrees with its footer metadata"),
              ),
            ),
      Event: (meta, frame) =>
        extkits.eventExtkit.exts[meta.extTag] === undefined
          ? unreadEvent(meta.extTag)(frame).pipe(Effect.map((body) => ({ ...meta, ...body })))
          : event(frame).pipe(
              Effect.flatMap((body) =>
                body.event._tag === meta.extTag
                  ? Effect.succeed({ ...meta, ...body })
                  : invalidFile("Event body disagrees with its footer metadata"),
              ),
            ),
      Session: (meta, frame) =>
        session(frame).pipe(
          Effect.flatMap((body) =>
            Equal.equals(Struct.omit(body.session, ["toolkitPatch"]), meta.session)
              ? Effect.succeed({ ...meta, ...body })
              : invalidFile("Session body disagrees with its footer metadata"),
          ),
        ),
    }),
  );
};

export const makeDecoder = (
  format: Pick<typeof Exchange, "EofCodec" | "EofLen" | "FooterCodec" | "ChunkCodec" | "DigestLen">,
) => {
  const decodeEof = Schema.decodeEffect(format.EofCodec);
  const decodeFooter = Schema.decodeEffect(format.FooterCodec);
  const decodeChunk = Schema.decodeEffect(format.ChunkCodec);
  const chunkOverhead = 2 * Uint32Array.BYTES_PER_ELEMENT + 1 + format.DigestLen;

  const readChunk = <E, R>(
    source: Bytes.Bytes<E, R>,
    entry: IndexedChunk,
    algorithm: Digest.Algorithm,
    footerDigest: Uint8Array | undefined,
  ) =>
    Effect.gen(function* () {
      const prefix = entry.position === 0n ? 0 : format.DigestLen;

      const bytes = yield* read(
        source,
        entry.position - BigInt(prefix),
        prefix + entry.len + chunkOverhead,
      );

      const chunk = yield* decodeChunk(bytes.subarray(prefix));

      if (chunk.len !== entry.len)
        return yield* invalidFile("Chunk length disagrees with its footer entry");

      // A torn block fails before it is decompressed.
      if ((yield* checksum(chunk.partBodies)) !== chunk.crc)
        return yield* invalidFile("Invalid chunk CRC");

      const partBodies = yield* partsOf(chunk.compression, chunk.partBodies);

      const seed = prefix === 0 ? yield* firstDigest(algorithm) : bytes.subarray(0, prefix);
      const digest = yield* chainDigest(algorithm, seed, partBodies);

      if (
        !ByteArray.Equivalence(digest, chunk.digest) ||
        (footerDigest !== undefined && !ByteArray.Equivalence(digest, footerDigest))
      )
        return yield* invalidFile("Invalid chunk digest");

      const offsets = yield* Effect.fromResult(frameOffsets(partBodies, entry.count));

      return { bodies: partBodies, offsets, seed: seed.slice(), digest };
    });

  const readIndex = <E, R>(
    source: Bytes.Bytes<E, R>,
    algorithm: Digest.Algorithm,
    capacity: number,
  ) =>
    Effect.gen(function* () {
      if (algorithm.outputLength !== format.DigestLen) {
        return yield* invalidFile(`Expected a ${format.DigestLen}-byte digest algorithm`);
      }

      if (!Number.isSafeInteger(capacity) || capacity < 0)
        return yield* invalidFile("Expected a nonnegative integer chunk cache capacity");

      const eofAt = ByteSize.toBigInt(yield* source.length) - BigInt(format.EofLen);

      if (eofAt < 0n) return yield* invalidFile("Missing exchange EOF");
      const eof = yield* read(source, eofAt, format.EofLen).pipe(Effect.flatMap(decodeEof));
      const footerAt = eofAt - BigInt(eof.footerLen);

      if (footerAt < 0n) return yield* invalidFile("Footer length exceeds file size");
      const bytes = yield* read(source, footerAt, eof.footerLen);
      const { crc, chunks: entries, metas, digest } = yield* decodeFooter(bytes);
      const payload = bytes.subarray(2 * Uint32Array.BYTES_PER_ELEMENT, -format.DigestLen);

      if ((yield* checksum(payload)) !== crc) return yield* invalidFile("Invalid footer CRC");
      const metasFrame = payload.subarray(entries.length * 2 * Uint32Array.BYTES_PER_ELEMENT);

      if ((yield* Effect.fromResult(frameLength(metasFrame))) !== metasFrame.length)
        return yield* invalidFile("Unexpected bytes after footer metadata");
      const chunks: Array<IndexedChunk> = [];
      let position = 0n;
      let first = 0;

      for (const entry of entries) {
        if (entry.count === 0 || entry.len === 0)
          return yield* invalidFile("Empty chunk in footer");
        chunks.push({ ...entry, position, first });
        position += BigInt(entry.len + chunkOverhead);
        first += entry.count;
      }

      if (position !== footerAt || first !== metas.length)
        return yield* invalidFile("Chunk index disagrees with file size or metadata count");

      if (chunks.length === 0 && !ByteArray.Equivalence(digest, yield* firstDigest(algorithm)))
        return yield* invalidFile("Invalid empty trajectory digest");

      const load = (i: number) =>
        readChunk(source, chunks[i], algorithm, i === chunks.length - 1 ? digest : undefined);

      if (capacity === 0) return { chunks, metas, load };

      const cache = yield* Cache.makeWith(load, {
        capacity,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? Infinity : 0),
        requireServicesAt: "lookup",
      });

      return { chunks, metas, load: (i: number) => Cache.get(cache, i) };
    });

  return <K extends Extkits.Any>(extkits: K) => {
    const decodeBody = makeBodyDecoder(extkits);

    return <E, R>(
      source: Bytes.Bytes<E, R>,
      {
        digestAlgorithm: algorithm = Digest.md5,
        chunkCacheCapacity = 0,
      }: Exchange.DecodeOptions = {},
    ) => {
      const index = readIndex(source, algorithm, chunkCacheCapacity).pipe(
        Effect.cachedWithTTL((exit) => (Exit.isSuccess(exit) ? Infinity : 0)),
        Effect.runSync,
      );

      const atRange = (start: number, end: number) =>
        Effect.gen(function* () {
          const { chunks, metas, load } = yield* index;
          const from = Math.max(0, Math.trunc(start));
          const until = Math.min(metas.length, Math.trunc(end));
          const parts: Array<Trajectory.TrajectoryPart<K>> = [];

          if (!(from < until)) return parts;
          let previous: Uint8Array | undefined;

          for (let i = chunkAt(chunks, from); i < chunks.length && chunks[i].first < until; i++) {
            const chunk = yield* load(i);

            if (previous !== undefined && !ByteArray.Equivalence(previous, chunk.seed))
              return yield* invalidFile("Invalid chunk digest chain");
            previous = chunk.digest;

            const { first, count } = chunks[i];
            const stop = Math.min(count, until - first);

            for (let j = Math.max(0, from - first); j < stop; j++) {
              const frame = chunk.bodies.subarray(chunk.offsets[j], chunk.offsets[j + 1]);
              parts.push(yield* decodeBody(frame, metas[first + j]));
            }
          }

          return parts;
        });

      const metas = index.pipe(Effect.map((index) => index.metas));

      return {
        [FileTypeId]: FileTypeId,
        length: metas.pipe(Effect.map((metas) => metas.length)),
        metas,
        atRange,
        at: (i: number) =>
          Number.isInteger(i) && i >= 0
            ? atRange(i, i + 1).pipe(Effect.map(Arr.head))
            : Effect.succeedNone,
      };
    };
  };
};
