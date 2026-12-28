import type { SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { ExtensionKits } from "@trajs/core";
import type * as StreamingTrajectory from "@trajs/core/StreamingTrajectory";
import type * as Arr from "effect/Array";
import type * as Channel from "effect/Channel";

import type { AcpError } from "#/AcpError.ts";
import type * as Session from "#/Session.ts";

type AcpKits = ExtensionKits.ExtensionKits<
  ExtensionKits.Empty["tool"],
  typeof Session.kit,
  ExtensionKits.Empty["metric"],
  ExtensionKits.Empty["session"],
  typeof Session.responseKit
>;

export type EncodeChannel<
  Extkits extends ExtensionKits.Any & AcpKits = AcpKits,
  E = AcpError,
> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<StreamingTrajectory.StreamingTrajectoryParts<Extkits>>,
  E,
  unknown,
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E,
  unknown
>;

export type DecodeChannel<
  Extkits extends ExtensionKits.Any & AcpKits = AcpKits,
  E = AcpError,
> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E,
  unknown,
  Arr.NonEmptyReadonlyArray<StreamingTrajectory.StreamingTrajectoryParts<Extkits>>,
  E,
  unknown
>;
