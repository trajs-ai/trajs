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

const conversationTags = ["Response", "Event", "Session"] as const;

type ConversationTag = (typeof conversationTags)[number];

const conversationTagSet: ReadonlySet<string> = new Set(conversationTags);

/**
 * The trajectory parts that can change a prompt.
 *
 * **Details**
 *
 * A measurement, such as a {@link Session.MetricPart}, is a part of the other tags.
 * A reader that takes this type cannot observe a measurement, so it cannot feed on its own output.
 *
 * @stability stable
 * @category models
 */
export type ConversationPart<Extkits extends Extkits.Any> = Extract<
  TrajectoryPart<Extkits>,
  Readonly<{ _tag: ConversationTag }>
>;

/**
 * Checks whether `part` is a {@link ConversationPart}.
 *
 * @stability stable
 * @category guards
 */
export const isConversationPart = <Extkits extends Extkits.Any>(
  part: TrajectoryPart<Extkits>,
): part is ConversationPart<Extkits> => conversationTagSet.has(part._tag);

export type TrajectoryStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  TrajectoryPart<Extkits>,
  TrajectoryError | E,
  R
>;

/**
 * A {@link TrajectoryStream} of {@link ConversationPart} values.
 *
 * @stability stable
 * @category models
 */
export type ConversationStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  ConversationPart<Extkits>,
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

export type TrajectoryArray<Extkits extends Extkits.Any> = ReadonlyArray<TrajectoryPart<Extkits>>;

export const toStream = <Extkits extends Extkits.Any, E = never, R = never>(
  _file: TrajectoryFile<Extkits, E, R>,
): TrajectoryStream<Extkits, E, R> => {
  throw new Error("Not implemented");
};
