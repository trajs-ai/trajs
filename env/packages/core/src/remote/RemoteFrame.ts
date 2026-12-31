import { BytesLayout } from "@trajs/bytes";
import { Effect, Schema, SchemaGetter, SchemaIssue, SchemaTransformation } from "effect";

import type { Size } from "#/PtyEnv.ts";

type Status =
  | Readonly<{ _tag: "Exited"; code: number }>
  | Readonly<{ _tag: "Signaled"; signal: number }>;

type Stdout = Readonly<{ _tag: "Stdout"; data: Uint8Array }>;

type Exit = Readonly<{ _tag: "Exit"; status: Status }>;

export type ExecFrame = Stdout | Readonly<{ _tag: "Stderr"; data: Uint8Array }> | Exit;

export type PtyClientFrame =
  | Readonly<{ _tag: "Stdin"; data: Uint8Array }>
  | Readonly<{ _tag: "Resize"; size: Size }>;

export type PtyServerFrame = Stdout | Exit;

const MaxPayloadLength = 4 * 1024 * 1024;

const Bytes = Schema.Uint8Array.check(Schema.isMaxLength(MaxPayloadLength));

const Int32 = Schema.Finite.check(Schema.isInt32());

const ExitStatus = Schema.TaggedUnion({
  Exited: { code: Int32 },
  Signaled: { signal: Int32 },
});

const StatusJson = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("exited"),
    exit_code: Int32,
    signal: Schema.optionalKey(Schema.Never),
  }),
  Schema.Struct({
    status: Schema.Literal("signaled"),
    signal: Int32,
    exit_code: Schema.optionalKey(Schema.Never),
  }),
]).pipe(Schema.toTaggedUnion("status"));

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const Status = Bytes.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((bytes, options) =>
      Effect.try({
        try: () => decoder.decode(bytes),
        catch: () => new SchemaIssue.InvalidValue({ expected: "UTF-8" }, bytes, options),
      }),
    ),
    encode: SchemaGetter.transform((text) => encoder.encode(text)),
  }),
  Schema.decodeTo(Schema.fromJsonString(StatusJson)),
  Schema.decodeTo(
    ExitStatus,
    SchemaTransformation.transform({
      decode: StatusJson.match({
        exited: ({ exit_code }) => ExitStatus.cases.Exited.make({ code: exit_code }),
        signaled: ({ signal }) => ExitStatus.cases.Signaled.make({ signal }),
      }),
      encode: ExitStatus.match({
        Exited: ({ code }) => ({ status: "exited" as const, exit_code: code }),
        Signaled: ({ signal }) => ({ status: "signaled" as const, signal }),
      }),
    }),
  ),
) satisfies Schema.Codec<Status, Uint8Array>;

const SizeBytes = Schema.Uint8Array.check(Schema.isBetweenLength(4, 4));

const TerminalSize = BytesLayout.Struct({
  rows: BytesLayout.Uint16,
  columns: BytesLayout.Uint16,
}).pipe(BytesLayout.toCodec, Schema.encodeTo(SizeBytes)) satisfies Schema.Codec<Size, Uint8Array>;

const Stdin = Schema.Struct({ _tag: Schema.Literal(0).transform("Stdin"), data: Bytes });

const Stdout = Schema.Struct({ _tag: Schema.Literal(1).transform("Stdout"), data: Bytes });

const Stderr = Schema.Struct({ _tag: Schema.Literal(2).transform("Stderr"), data: Bytes });

const Exit = Schema.Struct({ _tag: Schema.Literal(3).transform("Exit"), status: Status }).pipe(
  Schema.encodeKeys({ status: "data" }),
);

const Resize = Schema.Struct({
  _tag: Schema.Literal(4).transform("Resize"),
  size: TerminalSize,
}).pipe(Schema.encodeKeys({ size: "data" }));

const Message = Schema.Struct({ _tag: Schema.Natural, data: Bytes });

const ExecHeaderLength = 5;

const frame = (headerLength: 1 | typeof ExecHeaderLength) =>
  Schema.Uint8Array.check(
    Schema.isBetweenLength(headerLength, headerLength + MaxPayloadLength),
    Schema.makeFilter(
      (bytes) =>
        headerLength === 1 ||
        BytesLayout.frameLength(bytes, 1, BytesLayout.Uint32) === bytes.length - headerLength ||
        "Expected the exec header to match the payload length",
    ),
  ).pipe(
    Schema.decodeTo(
      Message,
      SchemaTransformation.transform({
        decode: (bytes) => ({ _tag: bytes[0], data: bytes.subarray(headerLength) }),
        encode: ({ _tag, data }) => {
          const bytes = new Uint8Array(headerLength + data.length);
          bytes[0] = _tag;

          if (headerLength === ExecHeaderLength) {
            new DataView(bytes.buffer).setUint32(1, data.length);
          }

          bytes.set(data, headerLength);

          return bytes;
        },
      }),
    ),
  );

const Pty = frame(1);

export const ExecFrame: Schema.Codec<ExecFrame, Uint8Array> = frame(ExecHeaderLength)
  .pipe(Schema.decodeTo(Schema.Union([Stdout, Stderr, Exit])))
  .annotate({ identifier: "RemoteFrame.ExecFrame" }) satisfies Schema.Codec<ExecFrame, Uint8Array>;

export const PtyClientFrame: Schema.Codec<PtyClientFrame, Uint8Array> = Pty.pipe(
  Schema.decodeTo(Schema.Union([Stdin, Resize])),
).annotate({ identifier: "RemoteFrame.PtyClientFrame" }) satisfies Schema.Codec<
  PtyClientFrame,
  Uint8Array
>;

export const PtyServerFrame: Schema.Codec<PtyServerFrame, Uint8Array> = Pty.pipe(
  Schema.decodeTo(Schema.Union([Stdout, Exit])),
).annotate({ identifier: "RemoteFrame.PtyServerFrame" }) satisfies Schema.Codec<
  PtyServerFrame,
  Uint8Array
>;
