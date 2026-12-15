import { Schema } from "effect";

export const EntryType = Schema.Literals(["file", "directory"]);

export type EntryType = typeof EntryType.Type;

export const Entry = Schema.Struct({
  name: Schema.String,
  type: EntryType,
});

export type Entry = typeof Entry.Type;

export const Info = Schema.Struct({
  type: EntryType,
  size: Schema.Finite,
  modifiedAt: Schema.Option(Schema.Date),
});

export type Info = typeof Info.Type;

export const WatchEventType = Schema.Literals(["created", "updated", "removed"]);

export type WatchEventType = typeof WatchEventType.Type;

export const WatchEvent = Schema.Struct({
  type: WatchEventType,
  path: Schema.String,
});

export type WatchEvent = typeof WatchEvent.Type;
