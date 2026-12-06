/**
 * The trajectories a program keeps by key, read back one part at a time.
 *
 * A stored trajectory is read as a {@link Trajectory.TrajectoryFile}, which names a part by its
 * index, so a reader reaches a part without the ones before it. A call that fails answers with a
 * {@link TrajectoryStoreError}.
 *
 * @stability stable
 */
import type { BytesStore } from "@trajs/bytes";
import { Context, Data, Effect, Formatter, Layer, type Sink } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Trajectory from "#/Trajectory.ts";

/**
 * A store of trajectories, addressed by key.
 *
 * @stability stable
 * @category services
 */
export interface TrajectoryStore {
  /**
   * Returns the trajectory stored at `key`.
   */
  get: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    Trajectory.TrajectoryFile<Extkits, TrajectoryStoreError>,
    TrajectoryStoreError
  >;

  /**
   * Writes `trajectory` at `key`, and returns it as a file.
   */
  set: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => <E, R>(
    key: string,
    trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
  ) => Effect.Effect<
    Trajectory.TrajectoryFile<Extkits, TrajectoryStoreError>,
    TrajectoryStoreError,
    R
  >;

  /**
   * Returns a sink that writes the parts of the trajectory at `key`.
   */
  write: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    Sink.Sink<
      Trajectory.TrajectoryFile<Extkits, TrajectoryStoreError>,
      Trajectory.TrajectoryPart<Extkits>,
      never,
      TrajectoryStoreError
    >,
    TrajectoryStoreError
  >;

  /**
   * Deletes the trajectory stored at `key`.
   */
  remove: (key: string) => Effect.Effect<void, TrajectoryStoreError>;

  /**
   * Deletes every stored trajectory.
   */
  clear: Effect.Effect<void, TrajectoryStoreError>;

  /**
   * Deletes every trajectory whose key starts with `prefix`.
   */
  clearPrefix: (prefix: string) => Effect.Effect<void, TrajectoryStoreError>;

  /**
   * Returns the number of trajectories kept.
   */
  size: Effect.Effect<number, TrajectoryStoreError>;

  /**
   * Returns the keys of the trajectories kept.
   */
  keys: Effect.Effect<ReadonlyArray<string>, TrajectoryStoreError>;

  /**
   * Checks whether a trajectory is stored at `key`.
   */
  has: (key: string) => Effect.Effect<boolean, TrajectoryStoreError>;

  /**
   * Checks whether the store holds no trajectory.
   */
  isEmpty: Effect.Effect<boolean, TrajectoryStoreError>;
}

/**
 * The {@link TrajectoryStore} service.
 *
 * @stability stable
 * @category services
 */
export const TrajectoryStore = Context.Service<TrajectoryStore, TrajectoryStore>()(
  "@trajs/core/TrajectoryStore",
);

/**
 * No trajectory is stored at the key.
 *
 * @stability stable
 * @category errors
 */
export class TrajectoryStoreNotFound extends Data.TaggedError("TrajectoryStoreNotFound")<{
  readonly key: string;
}> {
  override get message(): string {
    return `No trajectory is stored at '${this.key}'`;
  }
}

/**
 * A call that failed, with the failure underneath in `cause`.
 *
 * **Details**
 *
 * `cause` holds what failed, such as a {@link BytesStore.ByteStoreError} of the backend or a
 * codec error of a part. `key` is undefined when the call names no single key, as in
 * {@link TrajectoryStore.keys} and {@link TrajectoryStore.clear}.
 *
 * @stability stable
 * @category errors
 */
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

/**
 * The failures a {@link TrajectoryStoreError} names.
 *
 * **When to use**
 *
 * Use with `Effect.catchReason` to answer a missing trajectory apart from a failed call.
 *
 * @stability stable
 * @category errors
 */
export type TrajectoryStoreErrorReason = TrajectoryStoreNotFound | TrajectoryStoreFailed;

/**
 * A failure to read or write a trajectory.
 *
 * @stability stable
 * @category errors
 */
export class TrajectoryStoreError extends Data.TaggedError("TrajectoryStoreError")<{
  readonly reason: TrajectoryStoreErrorReason;
}> {
  /**
   * Creates the failure of a lookup at `key` that found no trajectory.
   */
  static readonly notFound = (key: string) =>
    new TrajectoryStoreError({ reason: new TrajectoryStoreNotFound({ key }) });

  /**
   * Creates the failure of a call on `key`, or on the store when `key` is undefined, from the
   * failure underneath.
   */
  static readonly from =
    (key: string | undefined) =>
    (cause: unknown): TrajectoryStoreError =>
      new TrajectoryStoreError({ reason: new TrajectoryStoreFailed({ key, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

/**
 * A {@link TrajectoryStore} that keeps its frames in a {@link BytesStore.ByteStore}.
 *
 * @stability stable
 * @category layers
 */
export const layer: Layer.Layer<TrajectoryStore, never, BytesStore.ByteStore> = Layer.effect(
  TrajectoryStore,
  Effect.die(new Error("Not implemented")),
);
