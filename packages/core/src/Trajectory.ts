import { Schema, type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const mainSessionId = 0;

export const MainSessionMeta = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
});

export type MainSessionMeta = Schema.Schema.Type<typeof MainSessionMeta>;

export type MainSessionMetaEncoded = Schema.Codec.Encoded<typeof MainSessionMeta>;

export const MainSession = Schema.Struct({
  ...MainSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type MainSession = Schema.Schema.Type<typeof MainSession>;

export type MainSessionEncoded = Schema.Codec.Encoded<typeof MainSession>;

export const SubSessionMeta = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
});

export type SubSessionMeta = Schema.Schema.Type<typeof SubSessionMeta>;

export type SubSessionMetaEncoded = Schema.Codec.Encoded<typeof SubSessionMeta>;

export const SubSession = Schema.Struct({
  ...SubSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type SubSession = Schema.Schema.Type<typeof SubSession>;

export type SubSessionEncoded = Schema.Codec.Encoded<typeof SubSession>;

export const ResumeSessionMeta = Schema.TaggedStruct("resume", {
  resume: UuidFromByte,
});

export type ResumeSessionMeta = Schema.Schema.Type<typeof ResumeSessionMeta>;

export type ResumeSessionMetaEncoded = Schema.Codec.Encoded<typeof ResumeSessionMeta>;

export const ResumeSession = Schema.Struct({
  ...ResumeSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]),
});

export type SessionPartMeta = Schema.Schema.Type<typeof SessionPartMeta>;

export type SessionPartMetaEncoded = Schema.Codec.Encoded<typeof SessionPartMeta>;

export const SessionPartBody = <ExtraExtkit extends ExtraExtkit.Any>(extraExtkit: ExtraExtkit) =>
  Schema.Struct({
    session: Schema.Union([MainSession, SubSession, ResumeSession]),
    extra: Extra.fields(extraExtkit, "session"),
  });

export type SessionPartBody<ExtraExtkit extends ExtraExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPartBody<ExtraExtkit>>
>;

export type SessionPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionPartBody<ExtraExtkit.Any>>
>;

const sessionPart = <K extends ExtraExtkit.Any>(extraExtkit: K) =>
  Schema.TaggedStruct("Session", {
    uuid: Uuid,
    ...SessionPartBody(extraExtkit).fields,
  });

export const SessionPart = <K extends ExtraExtkit.Any>(extraExtkit: K) => sessionPart(extraExtkit);

export type SessionPart<K extends ExtraExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof sessionPart<K>>
>;

export type SessionPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof sessionPart<ExtraExtkit.Any>>
>;

export const TrajectoryPart = <E extends Extkits.Any>(extkits: E) =>
  Schema.Union([Session.SessionParts(extkits), sessionPart<E["extraExtkit"]>(extkits.extraExtkit)]);

export type TrajectoryPart<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof TrajectoryPart<Extkits>>
>;

export const TrajectoryPartMeta = Schema.Union([Session.SessionPartMetas, SessionPartMeta]);

export type TrajectoryPartMeta = Schema.Schema.Type<typeof TrajectoryPartMeta>;

const sourceTags = ["Response", "Event", "Session"] as const;

type SourceTag = (typeof sourceTags)[number];

const sourceTagSet: ReadonlySet<string> = new Set(sourceTags);

export type SourcePart<Extkits extends Extkits.Any> = Extract<
  TrajectoryPart<Extkits>,
  Readonly<{ _tag: SourceTag }>
>;

export const isSourcePart = <Extkits extends Extkits.Any>(
  part: TrajectoryPart<Extkits>,
): part is SourcePart<Extkits> => sourceTagSet.has(part._tag);

export type TrajectoryStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  TrajectoryPart<Extkits>,
  TrajectoryError | E,
  R
>;

export type SourceStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  SourcePart<Extkits>,
  TrajectoryError | E,
  R
>;

export type TrajectoryArray<Extkits extends Extkits.Any> = ReadonlyArray<TrajectoryPart<Extkits>>;
