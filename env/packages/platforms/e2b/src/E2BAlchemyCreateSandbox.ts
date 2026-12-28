import { CreateSandbox } from "@alchemy.run/e2b/CreateSandbox";
import { Effect } from "effect";

import * as internal from "#/internal/create-sandbox.ts";

export const platform = Effect.gen(function* () {
  const client = yield* CreateSandbox();

  return yield* internal.platform((request) =>
    client.create(request).pipe(Effect.map(({ sandboxId }) => sandboxId)),
  );
});
