import type { SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { ExtensionKits, Trajectory } from "@trajs/core";
import type * as Arr from "effect/Array";
import type * as Channel from "effect/Channel";

import type { AcpError } from "#/AcpError.ts";

export type EncodeChannel<Extkits extends ExtensionKits.Any, E = AcpError> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<Trajectory.TrajectoryParts<Extkits>>,
  E,
  unknown,
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E,
  unknown
>;

export type DecodeChannel<Extkits extends ExtensionKits.Any, E = AcpError> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E,
  unknown,
  Arr.NonEmptyReadonlyArray<Trajectory.TrajectoryParts<Extkits>>,
  E,
  unknown
>;
