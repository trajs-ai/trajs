import * as Sandboxes from "@distilled.cloud/e2b/sandboxes";
import { Effect } from "effect";

import * as internal from "#/internal/create-sandbox.ts";

export const platform = internal.platform((request) =>
  Sandboxes.createSandbox(request).pipe(Effect.map(({ sandboxID }) => sandboxID)),
);
