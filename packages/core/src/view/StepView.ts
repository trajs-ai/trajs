import { Data, Match, Stream } from "effect";

import type * as Extkits from "#/Extkits.ts";
import type * as Session from "#/Session.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

type ResponsePartOf<Extkits extends Extkits.Any> = Session.ResponsePart<
  Extkits["toolkit"],
  Extkits["extraExtkit"]
>;

type EventPartOf<Extkits extends Extkits.Any> = Session.EventPart<Extkits["eventExtkit"]>;

export class ResponseStep<Extkits extends Extkits.Any> extends Data.TaggedClass("Response")<{
  readonly response: ReadonlyArray<ResponsePartOf<Extkits>>;
}> {}

export class EventStep<Extkits extends Extkits.Any> extends Data.TaggedClass("Event")<{
  readonly event: EventPartOf<Extkits>;
}> {}

export type Step<Extkits extends Extkits.Any> = ResponseStep<Extkits> | EventStep<Extkits>;

// The responses a part leaves open, and the steps it closed.
type Assembly<Extkits extends Extkits.Any> = readonly [
  Array<ResponsePartOf<Extkits>>,
  ReadonlyArray<Step<Extkits>>,
];

const close = <Extkits extends Extkits.Any>(
  run: Array<ResponsePartOf<Extkits>>,
): ReadonlyArray<Step<Extkits>> =>
  // The step copies the run, so the fold may keep filling the array it hands on.
  run.length === 0 ? [] : [new ResponseStep<Extkits>({ response: [...run] })];

const eventStep = <Extkits extends Extkits.Any>(
  run: Array<ResponsePartOf<Extkits>>,
  event: EventPartOf<Extkits>,
): ReadonlyArray<Step<Extkits>> => [...close(run), new EventStep<Extkits>({ event })];

export const steps = <Extkits extends Extkits.Any, E = never, R = never>(
  stream: Session.SessionStream<Extkits, E, R>,
): Stream.Stream<Step<Extkits>, TrajectoryError | E, R> =>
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
          // A metric result stays out of the conversation, since `MetricView`
          // hands it to the parts it names.
          Match.tag("Metric", (): Assembly<Extkits> => [run, []]),
          Match.exhaustive,
        ),
      { onHalt: close<Extkits> },
    ),
  );
