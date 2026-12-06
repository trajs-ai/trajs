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

export interface TrajectoryFile<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<TrajectoryPart<Extkits>>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<TrajectoryArray<Extkits>, TrajectoryError | E, R>;
}

export const toStream = <Extkits extends Extkits.Any, E = never, R = never>(
  _file: TrajectoryFile<Extkits, E, R>,
): TrajectoryStream<Extkits, E, R> => {
  throw new Error("Not implemented");
};
