import type { BytesStore } from "@trajs/bytes";
import { Context, Data, Effect, Formatter, Layer, type Sink } from "effect";

import * as Exchange from "#/Exchange.ts";
import * as Extkits from "#/Extkits.ts";
import * as Trajectory from "#/Trajectory.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface TrajectoryStore {
  get: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (key: string) => Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, TrajectoryStoreError> &
      Readonly<{
        digest: string;
        metas: Exchange.PartMetaArray;
      }>,
    TrajectoryStoreError,
    Extkits.DecodingServices<Extkits>
  >;

  set: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => <E, R>(
    key: string,
    trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
  ) => Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, TrajectoryStoreError, Extkits.DecodingServices<Extkits>>,
    TrajectoryStoreError,
    R | Extkits.EncodingServices<Extkits>
  >;

  write: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    Sink.Sink<
      TrajectoryFile.TrajectoryFile<
        Extkits,
        TrajectoryStoreError,
        Extkits.DecodingServices<Extkits>
      >,
      Trajectory.TrajectoryPart<Extkits>,
      never,
      TrajectoryStoreError,
      Extkits.EncodingServices<Extkits>
    >,
    TrajectoryStoreError
  >;

  remove: (key: string) => Effect.Effect<void, TrajectoryStoreError>;

  clear: Effect.Effect<void, TrajectoryStoreError>;

  clearPrefix: (prefix: string) => Effect.Effect<void, TrajectoryStoreError>;

  size: Effect.Effect<number, TrajectoryStoreError>;

  keys: Effect.Effect<ReadonlyArray<string>, TrajectoryStoreError>;

  has: (key: string) => Effect.Effect<boolean, TrajectoryStoreError>;

  isEmpty: Effect.Effect<boolean, TrajectoryStoreError>;
}

export const TrajectoryStore = Context.Service<TrajectoryStore, TrajectoryStore>()(
  "@trajs/core/TrajectoryStore",
);

export class TrajectoryStoreNotFound extends Data.TaggedError("TrajectoryStoreNotFound")<{
  readonly key: string;
}> {
  override get message(): string {
    return `No trajectory is stored at '${this.key}'`;
  }
}

export class TrajectoryStoreFailed extends Data.TaggedError("TrajectoryStoreFailed")<{
  readonly key: string | undefined;
  readonly cause: unknown;
}> {
  override get message(): string {
    return this.key === undefined
      ? `Failed to read or write the store: ${Formatter.format(this.cause)}`
      : `Failed to read or write '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

export type TrajectoryStoreErrorReason = TrajectoryStoreNotFound | TrajectoryStoreFailed;

export class TrajectoryStoreError extends Data.TaggedError("TrajectoryStoreError")<{
  readonly reason: TrajectoryStoreErrorReason;
}> {
  static readonly notFound = (key: string) =>
    new TrajectoryStoreError({ reason: new TrajectoryStoreNotFound({ key }) });

  static readonly from =
    (key: string | undefined) =>
    (cause: unknown): TrajectoryStoreError =>
      new TrajectoryStoreError({ reason: new TrajectoryStoreFailed({ key, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

export const layer: Layer.Layer<TrajectoryStore, never, BytesStore.ByteStore> = Layer.effect(
  TrajectoryStore,
  Effect.die(new Error("Not implemented")),
);
