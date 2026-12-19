import { PtyEnv } from "@trajs/env";
import { Match } from "effect";

export const errorOf =
  (program: string) =>
  (error: { readonly _tag: string }): PtyEnv.PtyError =>
    Match.value(error._tag).pipe(
      Match.when("SandboxNotRunning", () => PtyEnv.PtyError.unavailable(program, error)),
      Match.when("NotFound", () => PtyEnv.PtyError.unavailable(program, error)),
      Match.orElse(() => PtyEnv.PtyError.failed(program, error)),
    );
