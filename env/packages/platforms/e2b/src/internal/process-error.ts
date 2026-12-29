import { ProcessError } from "@trajs/env";
import { Match } from "effect";

export const errorOf =
  (program: string) =>
  (error: { readonly _tag: string }): ProcessError =>
    Match.value(error._tag).pipe(
      Match.whenOr("SandboxNotRunning", "NotFound", () => ProcessError.unavailable(program, error)),
      Match.whenOr("Forbidden", "Unauthorized", () => ProcessError.permissionDenied(program)),
      Match.orElse(() => ProcessError.failed(program, error)),
    );
