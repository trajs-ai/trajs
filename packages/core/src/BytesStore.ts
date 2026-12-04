import { Context, Data, Effect, Formatter } from "effect";

import { type Bytes, type BytesSink } from "#/Bytes.ts";

export interface ByteStore {
  readonly read: (id: string) => Effect.Effect<Bytes<ByteStoreError>, ByteStoreError>;

  readonly write: (id: string) => BytesSink<ByteStoreError>;

  readonly remove: (id: string) => Effect.Effect<void, ByteStoreError>;

  readonly has: (id: string) => Effect.Effect<boolean, ByteStoreError>;

  readonly list: () => Effect.Effect<ReadonlyArray<string>, ByteStoreError>;
}

export const ByteStore = Context.Service<ByteStore, ByteStore>()("@trajs/core/ByteStore");

export class ByteStoreError extends Data.TaggedError("ByteStoreError")<{
  id: string;
  cause: unknown;
}> {
  static readonly from = (id: string) => (cause: unknown) => new ByteStoreError({ id, cause });

  override get message(): string {
    return `Failed to read or write '${this.id}': ${Formatter.format(this.cause)}`;
  }
}
