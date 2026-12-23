// Reward events reported to the Agent Lightning Gateway at
// `POST /api/rollouts/{rollout_id}/attempt/{attempt_id}/events`.
import { Schema } from "effect";

export type Data = Readonly<{
  value: number;
  message?: string;
  source?: string;
  reason?: string;
}>;

export type DataEncoded = Readonly<{
  value: number;
  message?: string;
  source?: string;
  reason?: string;
}>;

export const Data: Schema.Struct<{
  readonly value: Schema.Finite;
  readonly message: Schema.optional<Schema.String>;
  readonly source: Schema.optional<Schema.String>;
  readonly reason: Schema.optional<Schema.String>;
}> = Schema.Struct({
  value: Schema.Finite,
  message: Schema.optional(Schema.String),
  source: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
}).annotate({ identifier: "RewardData" }) satisfies Schema.Codec<Data, DataEncoded>;

export type EventCreate = Readonly<{
  event_type: "reward";
  data: Data;
}>;

export type EventCreateEncoded = Readonly<{
  event_type: "reward";
  data: DataEncoded;
}>;

export const EventCreate: Schema.Struct<{
  readonly event_type: Schema.tag<"reward">;
  readonly data: typeof Data;
}> = Schema.Struct({
  event_type: Schema.tag("reward"),
  data: Data,
}).annotate({ identifier: "RewardEventCreate" }) satisfies Schema.Codec<
  EventCreate,
  EventCreateEncoded
>;

export type Event = Readonly<{
  event_type: "reward";
  rollout_id: string;
  attempt_id: string;
  timestamp: number;
  data: Data;
}>;

export type EventEncoded = Readonly<{
  event_type: "reward";
  rollout_id: string;
  attempt_id: string;
  timestamp: number;
  data: DataEncoded;
}>;

export const Event: Schema.Struct<{
  readonly event_type: Schema.tag<"reward">;
  readonly rollout_id: Schema.String;
  readonly attempt_id: Schema.String;
  readonly timestamp: Schema.Finite;
  readonly data: typeof Data;
}> = Schema.Struct({
  event_type: Schema.tag("reward"),
  rollout_id: Schema.String,
  attempt_id: Schema.String,
  timestamp: Schema.Finite,
  data: Data,
}).annotate({ identifier: "RewardEvent" }) satisfies Schema.Codec<Event, EventEncoded>;
