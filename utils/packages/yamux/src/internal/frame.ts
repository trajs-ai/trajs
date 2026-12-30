import * as BinaryLayout from "@trajs/bytes/BinaryLayout";
import { type Array, Data, Effect, Predicate, Schema, Stream } from "effect";
import type { Socket } from "effect/socket";

export const initialWindow = 256 * 1024;
export const Flag = { SYN: 1, ACK: 2, FIN: 4, RST: 8 } as const;
export const GoAway = { Normal: 0, ProtocolError: 1, InternalError: 2 } as const;

export class ProtocolError extends Data.TaggedError("ProtocolError")<{
  readonly message: string;
}> {}

const byte = BinaryLayout.binary(Data.taggedEnum<BinaryLayout.BinaryInfo>().Integer({ width: 1 }));

const Header = BinaryLayout.Struct({
  version: Schema.Literal(0).pipe(byte),
  type: Schema.Literals([0, 1, 2, 3])
    .transform(["Data", "WindowUpdate", "Ping", "GoAway"])
    .pipe(byte),
  flags: BinaryLayout.Uint16,
  streamId: BinaryLayout.Uint32,
  length: BinaryLayout.Uint32,
})
  .pipe(BinaryLayout.toCodec)
  .check(
    Schema.makeFilter(({ type, flags, streamId, length }) => {
      switch (type) {
        case "Ping":
          return (streamId === 0 && (flags === Flag.SYN || flags === Flag.ACK)) || "Invalid Ping";
        case "GoAway":
          return (
            (streamId === 0 && flags === 0 && length <= GoAway.InternalError) || "Invalid GoAway"
          );
        case "Data":
        case "WindowUpdate":
          if (streamId === 0) return "Missing stream ID";

          if (
            flags > 0xf ||
            (flags & Flag.SYN && flags & Flag.ACK) ||
            (flags & Flag.RST && flags !== Flag.RST)
          )
            return "Invalid stream flags";

          return type !== "Data" || length <= initialWindow || "Data exceeds receive window";
      }
    }),
  );

interface StreamHeader {
  readonly streamId: number;
  readonly flags: number;
}

export type Frame = Data.TaggedEnum<{
  Data: StreamHeader & { readonly data: Uint8Array };
  WindowUpdate: StreamHeader & { readonly delta: number };
  Ping: { readonly id: number; readonly flags: number };
  GoAway: { readonly code: number };
}>;

export const Frame = Data.taggedEnum<Frame>();

const encodeHeader = Schema.encodeSync(Header);
const decodeHeader = Schema.decodeEffect(Header);

export const encode = (frame: Frame): Array.NonEmptyReadonlyArray<Uint8Array> => {
  const header = (streamId: number, flags: number, length: number) =>
    encodeHeader({ version: 0, type: frame._tag, streamId, flags, length });

  return Frame.$match(frame, {
    Data: ({ streamId, flags, data }) => [header(streamId, flags, data.length), data] as const,
    WindowUpdate: ({ streamId, flags, delta }) => [header(streamId, flags, delta)] as const,
    Ping: ({ id, flags }) => [header(0, flags, id)] as const,
    GoAway: ({ code }) => [header(0, 0, code)] as const,
  });
};

export const decode = (
  pull: Effect.Effect<Array.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>,
) =>
  Stream.suspend(() => {
    let batch: ReadonlyArray<Uint8Array> = [];
    let index = 0;
    let offset = 0;

    const continuation = pull.pipe(
      Effect.mapError((error) =>
        Predicate.isTagged(error.reason, "SocketCloseError") && error.reason.code === 1000
          ? new ProtocolError({ message: "Truncated Yamux frame" })
          : error,
      ),
    );

    const read = Effect.fnUntraced(function* (
      size: number,
      first: typeof continuation = continuation,
    ) {
      let buffer: Uint8Array | undefined;
      let written = 0;

      while (written < size) {
        if (index === batch.length) {
          const next = written === 0 ? first : continuation;
          batch = yield* next;
          index = 0;
        }

        const chunk = batch[index];
        const end = Math.min(chunk.length, offset + size - written);
        const part = chunk.subarray(offset, end);
        offset = end;

        if (offset === chunk.length) {
          index++;
          offset = 0;
        }

        if (part.length === size) return part;
        buffer ??= new Uint8Array(size);
        buffer.set(part, written);
        written += part.length;
      }

      return buffer ?? new Uint8Array(0);
    });

    return Stream.fromEffectRepeat(
      Effect.gen(function* () {
        const { type, streamId, flags, length } = yield* read(12, pull).pipe(
          Effect.flatMap(decodeHeader),
          Effect.catchTag("SchemaError", (error) =>
            Effect.fail(new ProtocolError({ message: error.message })),
          ),
        );

        switch (type) {
          case "Data":
            return Frame.Data({ streamId, flags, data: yield* read(length) });
          case "WindowUpdate":
            return Frame.WindowUpdate({ streamId, flags, delta: length });
          case "Ping":
            return Frame.Ping({ id: length, flags });
          case "GoAway":
            return Frame.GoAway({ code: length });
        }
      }),
    );
  });
