import { ProcessEnv } from "@trajs/env";
import { Match } from "effect";

export const errorOf =
  (program: string) =>
  (error: { readonly _tag: string }): ProcessEnv.ProcessError =>
    Match.value(error._tag).pipe(
      Match.when("SandboxNotFound", () => ProcessEnv.ProcessError.unavailable(program, error)),
      Match.when("SessionNotFound", () => ProcessEnv.ProcessError.unavailable(program, error)),
      Match.when("NotFound", () => ProcessEnv.ProcessError.unavailable(program, error)),
      Match.when("Forbidden", () => ProcessEnv.ProcessError.permissionDenied(program)),
      Match.when("Unauthorized", () => ProcessEnv.ProcessError.permissionDenied(program)),
      Match.orElse(() => ProcessEnv.ProcessError.failed(program, error)),
    );
