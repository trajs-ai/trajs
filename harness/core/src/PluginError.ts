import { type TrajectoryError } from "@trajs/core";
import { Data, Formatter } from "effect";

export class PluginFailed extends Data.TaggedError("PluginFailed")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return `Plugin failed: ${Formatter.format(this.cause)}`;
  }
}

export type PluginError = PluginFailed | TrajectoryError;
