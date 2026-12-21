import { Data, Match, Stream } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as SessionParts from "#/SessionParts.ts";
import type * as SessionStream from "#/SessionStream.ts";

type ResponsePartOf<Extkits extends ExtensionKits.Any> = SessionParts.ResponsePart<
  ExtensionKits.ToolkitOf<Extkits>,
  Extkits["extra"]
>;

type EventPartOf<Extkits extends ExtensionKits.Any> = SessionParts.EventPart<Extkits["event"]>;

export class ResponseStep<Extkits extends ExtensionKits.Any> extends Data.TaggedClass("Response")<{
  readonly response: ReadonlyArray<ResponsePartOf<Extkits>>;
}> {}

export class EventStep<Extkits extends ExtensionKits.Any> extends Data.TaggedClass("Event")<{
  readonly event: EventPartOf<Extkits>;
}> {}

export type Step<Extkits extends ExtensionKits.Any> = ResponseStep<Extkits> | EventStep<Extkits>;

type Assembly<Extkits extends ExtensionKits.Any> = readonly [
  Array<ResponsePartOf<Extkits>>,
  ReadonlyArray<Step<Extkits>>,
];

const close = <Extkits extends ExtensionKits.Any>(
  run: Array<ResponsePartOf<Extkits>>,
): ReadonlyArray<Step<Extkits>> =>
  run.length === 0 ? [] : [new ResponseStep<Extkits>({ response: [...run] })];

const eventStep = <Extkits extends ExtensionKits.Any>(
  run: Array<ResponsePartOf<Extkits>>,
  event: EventPartOf<Extkits>,
): ReadonlyArray<Step<Extkits>> => [...close(run), new EventStep<Extkits>({ event })];

export const steps = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: SessionStream.SessionStream<Extkits, E, R>,
): Stream.Stream<Step<Extkits>, E, R> =>
  stream.pipe(
    Stream.mapAccum(
      (): Array<ResponsePartOf<Extkits>> => [],
      (run, part): Assembly<Extkits> =>
        Match.value(part).pipe(
          Match.tag("Response", (part): Assembly<Extkits> => {
            run.push(part);

            return [run, []];
          }),
          Match.tag("Event", (part): Assembly<Extkits> => [[], eventStep(run, part)]),
          Match.tag("Metric", (): Assembly<Extkits> => [run, []]),
          Match.exhaustive,
        ),
      { onHalt: close<Extkits> },
    ),
  );
