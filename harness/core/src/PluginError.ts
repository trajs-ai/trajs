import { type TrajectoryError } from "@trajs/core";
import { Data, Formatter } from "effect";

/**
 * A failure a plugin reports, with the failure underneath in `cause`.
 *
 * **Details**
 *
 * `cause` holds what failed, such as a tool call, a model call, or a part the
 * plugin may not append. The reasons are not named yet, so a caller keeps what
 * it caught in `cause`.
 *
 * @stability stable
 * @category errors
 */
export class PluginFailed extends Data.TaggedError("PluginFailed")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return `Plugin failed: ${Formatter.format(this.cause)}`;
  }
}

/**
 * The failures a plugin reports to the harness.
 *
 * **Details**
 *
 * Reading the trajectory can fail, so the event surface reports a
 * {@link TrajectoryError} next to a {@link PluginFailed}.
 *
 * @stability stable
 * @category errors
 */
export type PluginError = PluginFailed | TrajectoryError;
