import { Effect, Option, Schema, type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const mainSessionId = "main";

export const MainSession = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  toolkit: Toolkit.ToolkitRepresentation,
});

export type MainSession = Readonly<{
  id: "main";
  toolkit: Toolkit.ToolkitRepresentation;
}>;

export const SubSession = Schema.TaggedStruct("sub", {
  id: Schema.String,
  fork: Uuid,
  toolkit: Toolkit.ToolkitRepresentation,
});

export type SubSession = Readonly<{
  id: string;
  fork: string;
  toolkit: Toolkit.ToolkitRepresentation;
}>;

export const ResumeSession = Schema.TaggedStruct("resume", {
  id: Schema.String,
  resume: Uuid,
  toolkit: Toolkit.ToolkitRepresentationPatch,
});

export type ResumeSession = Readonly<{
  id: string;
  resume: string;
  toolkit: Toolkit.ToolkitRepresentation;
}>;

const sessionPart = <K extends ExtraExtkit.Any>(extraExtkit: K) =>
  Schema.TaggedStruct("Session", {
    session: Schema.Union([MainSession, SubSession, ResumeSession]),
    uuid: Uuid,
    ...Extra.partFields<K, "session">(extraExtkit, "session"),
  });

/**
 * Creates a session part schema for the supplied plugin declarations.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPart = <K extends ExtraExtkit.Any>(extraExtkit: K) => sessionPart(extraExtkit);

export type SessionPart<K extends ExtraExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof sessionPart<K>>
>;

export type SessionPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof sessionPart<ExtraExtkit.Any>>
>;

export const TrajectoryPart = <E extends Extkits.Any>(extkits: E) =>
  Schema.Union([Session.SessionPart(extkits), sessionPart<E["extraExtkit"]>(extkits.extraExtkit)]);

export type TrajectoryPart<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof TrajectoryPart<Extkits>>
>;

export type TrajectoryStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  TrajectoryPart<Extkits>,
  TrajectoryError | E,
  R
>;

export type TrajectoryStreamWithExts<
  Extkits extends Extkits.Any,
  E = never,
  R = never,
> = TrajectoryStream<Extkits, E, R> & Readonly<{ extkits: Extkits }>;

export interface TrajectoryFile<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<TrajectoryPart<Extkits>>, TrajectoryError | E, R>;
}

export type TrajectoryFileWithExts<
  Extkits extends Extkits.Any,
  E = never,
  R = never,
> = TrajectoryFile<Extkits, E, R> & Readonly<{ extkits: Extkits }>;

export const toStream = <Extkits extends Extkits.Any, E = never, R = never>(
  _file: TrajectoryFile<Extkits, E, R>,
): TrajectoryStream<Extkits, E, R> => {
  throw new Error("Not implemented");
};
