# @trajs/envirt

Wrap a Bash-backed `ShellEnv` with virtual commands. Each layer has its own
registry. A matched handler returns the shell result directly, including any
failure or nonzero exit.

```ts
import { ExitStatus, ShellEnv } from "@trajs/env";
import { Bash, Command } from "@trajs/envirt";
import { Effect, Layer } from "effect";

const greet = Command.make("greet", ({ args }) =>
  Effect.succeed({
    stdout: `Hello ${args[0]}\n`,
    stderr: "",
    exit: ExitStatus.cases.ReportedCode.make({ code: 0 }),
  }),
);

const run = (host: Layer.Layer<ShellEnv.ShellEnv>) =>
  ShellEnv.run({ script: "greet 'Jane Doe'" }).pipe(
    Effect.provide(Bash.layer({ commands: [greet] }).pipe(Layer.provide(host))),
  );
```

The whole script must be a single registered command with literal arguments.
An optional `cd 'some dir' &&` prefix supplies `directory` to the handler, which
is responsible for resolving and checking that path. One `<<` heredoc supplies
`stdin` verbatim, including trailing newlines, without shell expansion.

Other scripts, including pipelines, multiple statements, dynamic arguments
and file redirections, go to the underlying shell unchanged.
