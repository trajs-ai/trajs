import { Effect, Option, Schema, type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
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

export const SessionPart = () =>
  Schema.TaggedStruct("Session", {
    session: Schema.Union([MainSession, SubSession, ResumeSession]),
    uuid: Uuid,
  });

export type SessionPart = Schema.Schema.Type<ReturnType<typeof SessionPart>>;

export type SessionPartEncoded = Schema.Codec.Encoded<ReturnType<typeof SessionPart>>;

export const TrajectoryPart = <Extkits extends Extkits.Any>({
  toolkit,
  metricExtkit,
  eventExtkit,
}: Extkits) =>
  Schema.Union([Session.SessionPart({ toolkit, metricExtkit, eventExtkit }), SessionPart()]);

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

export interface TrajectoryBuffer<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<TrajectoryPart<Extkits>>, TrajectoryError | E, R>;
}

export type TrajectoryBufferWithExts<
  Extkits extends Extkits.Any,
  E = never,
  R = never,
> = TrajectoryBuffer<Extkits, E, R> & Readonly<{ extkits: Extkits }>;

export const toStream = <Extkits extends Extkits.Any, E = never, R = never>(
  _buffer: TrajectoryBuffer<Extkits, E, R>,
): TrajectoryStream<Extkits, E, R> => {
  throw new Error("Not implemented");
};
