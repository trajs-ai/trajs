import { Context, Effect, type Scope } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import type { SandboxError } from "#/Memenv.ts";

export interface Storage {
  readonly sql: Effect.Effect<SqlClient>;
}

export const Storage = Context.Service<Storage, Storage>()("@trajs/env-memenv/internal/Storage");

export const open: Effect.Effect<Storage, SandboxError, Scope.Scope> = Effect.sync(() => ({
  sql: Effect.die("SQLite not implemented"),
}));
