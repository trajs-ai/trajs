import { Schema } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([
    Session.MainSession(SessionExtensionKit.empty),
    Session.SubSession(SessionExtensionKit.empty),
    Session.ResumeSession,
  ]),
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
