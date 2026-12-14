import { Schema } from "effect";

// A link, a device, or an unknown kind states a file, since the abstraction has
// no other kinds.
export const EntryType = Schema.Literals(["file", "directory"]);

export type EntryType = typeof EntryType.Type;

export const Entry = Schema.Struct({
  name: Schema.String,
  type: EntryType,
});

export type Entry = typeof Entry.Type;

// A directory holds no bytes of its own, so it states a size of 0. A platform
// that reports no modification time states `Option.none()`.
export const Info = Schema.Struct({
  type: EntryType,
  size: Schema.Finite,
  modifiedAt: Schema.Option(Schema.Date),
});

export type Info = typeof Info.Type;

export const WatchEventType = Schema.Literals(["created", "updated", "removed"]);

export type WatchEventType = typeof WatchEventType.Type;

// A change names the entry relative to the watched directory, the way a
// directory listing names its children.
export const WatchEvent = Schema.Struct({
  type: WatchEventType,
  path: Schema.String,
});

export type WatchEvent = typeof WatchEvent.Type;
