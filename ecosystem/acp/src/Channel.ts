import type { SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { ExtensionKits } from "@trajs/core";
import type * as StreamingTrajectory from "@trajs/core/StreamingTrajectory";
import type * as Arr from "effect/Array";
import type * as Channel from "effect/Channel";

import type { AcpError } from "#/AcpError.ts";
import * as internal from "#/internal/channel.ts";

export const kits = internal.kits;

type AcpKits = typeof kits;

export type EncodeChannel<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
  E = never,
> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<StreamingTrajectory.StreamingTrajectoryParts<Extkits & AcpKits>>,
  E | AcpError,
  unknown,
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E | AcpError,
  unknown
>;

export type DecodeChannel<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
  E = never,
> = Channel.Channel<
  Arr.NonEmptyReadonlyArray<SessionUpdate>,
  E | AcpError,
  unknown,
  Arr.NonEmptyReadonlyArray<StreamingTrajectory.StreamingTrajectoryParts<Extkits & AcpKits>>,
  E | AcpError,
  unknown
>;

export const encode: (sessionId: number) => EncodeChannel = internal.encode;

export const decode: DecodeChannel = internal.decode;
