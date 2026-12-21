import { Schema } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid, UuidFromByte } from "#/internal/schema.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";

export const mainSessionId = 0;

export const MainSession = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type MainSession = Schema.Schema.Type<typeof MainSession>;

export type MainSessionEncoded = Schema.Codec.Encoded<typeof MainSession>;

export const SubSession = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type SubSession = Schema.Schema.Type<typeof SubSession>;

export type SubSessionEncoded = Schema.Codec.Encoded<typeof SubSession>;

export const ResumeSession = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([MainSession, SubSession, ResumeSession]),
});

export type SessionPartMeta = Schema.Schema.Type<typeof SessionPartMeta>;

export type SessionPartMetaEncoded = Schema.Codec.Encoded<typeof SessionPartMeta>;

export const SessionPartBody = <ExtraExtkit extends ExtraExtensionKit.Any>(extra: ExtraExtkit) =>
  Schema.Struct({
    toolkitPatch: Schema.optional(ToolExtensionKit.ToolkitRepresentationPatch),
    extra: Extra.fields(extra, "session"),
  });

export type SessionPartBody<ExtraExtkit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPartBody<ExtraExtkit>>
>;

export type SessionPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionPartBody<ExtraExtensionKit.Any>>
>;

export const SessionPart = <Kit extends ExtraExtensionKit.Any>(extra: Kit) =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...SessionPartBody(extra).fields,
  });

export type SessionPart<Kit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPart<Kit>>
>;

export type SessionPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionPart<ExtraExtensionKit.Any>>
>;

export type TrajectoryParts<Extkits extends ExtensionKits.Any> =
  | SessionParts.SessionParts<Extkits>
  | SessionPart<Extkits["extra"]>;

const makeTrajectoryParts = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  Schema.Union([SessionParts.SessionParts(extkits), SessionPart<Extkits["extra"]>(extkits.extra)]);

export const TrajectoryParts: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => Schema.Schema<TrajectoryParts<Extkits>> &
  Omit<ReturnType<typeof makeTrajectoryParts<Extkits>>, "Type"> = makeTrajectoryParts;

export const TrajectoryPartMeta = Schema.Union([SessionParts.SessionPartMetas, SessionPartMeta]);

export type TrajectoryPartMeta = Schema.Schema.Type<typeof TrajectoryPartMeta>;

export type TrajectoryArray<Extkits extends ExtensionKits.Any> = ReadonlyArray<
  TrajectoryParts<Extkits>
>;
