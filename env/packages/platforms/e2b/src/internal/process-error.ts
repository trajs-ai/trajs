import { ProcessEnv } from "@trajs/env";
import { Match } from "effect";

export const errorOf =
  (program: string) =>
  (error: { readonly _tag: string }): ProcessEnv.ProcessError =>
    Match.value(error._tag).pipe(
      Match.whenOr("SandboxNotRunning", "NotFound", () =>
        ProcessEnv.ProcessError.unavailable(program, error),
      ),
      Match.whenOr("Forbidden", "Unauthorized", () =>
        ProcessEnv.ProcessError.permissionDenied(program),
      ),
      Match.orElse(() => ProcessEnv.ProcessError.failed(program, error)),
    );
