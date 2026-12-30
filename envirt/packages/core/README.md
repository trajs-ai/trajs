# @trajs/envirt

Wrap a `CommandEnv` or a Bash-backed `ShellEnv` with virtual commands. Each
layer has its own registry. Unmatched requests go to the underlying service
unchanged. A matched handler's failure or nonzero exit never triggers a retry.

```ts
import { CommandEnv, ExitStatus, ShellEnv } from "@trajs/env";
import { Command, Shell } from "@trajs/envirt";
import { Effect, Layer } from "effect";

const greet = Command.make("greet", ({ args }) =>
  Effect.succeed({
    stdout: `Hello ${args[0]}\n`,
    stderr: "",
    exit: ExitStatus.cases.ReportedCode.make({ code: 0 }),
  }),
);

const runCommand = (host: Layer.Layer<CommandEnv.CommandEnv>) =>
  CommandEnv.run({ program: "greet", args: ["Jane Doe"] }).pipe(
    Effect.provide(Command.layer({ commands: [greet] }).pipe(Layer.provide(host))),
  );

const runShell = (host: Layer.Layer<ShellEnv.ShellEnv>) =>
  ShellEnv.run({ script: "greet 'Jane Doe'" }).pipe(
    Effect.provide(Shell.layer({ commands: [greet] }).pipe(Layer.provide(host))),
  );
```

`Command.layer` matches `program` exactly. The handler receives the literal
arguments (default `[]`), `directory`, `environment` and an empty `stdin`.
The layer encodes the handler's stdout and stderr as UTF-8 bytes.

For `Shell.layer`, the whole script must be a single registered command with
literal arguments.
An optional `cd 'some dir' &&` prefix supplies `directory` to the handler, which
is responsible for resolving and checking that path. One `<<` heredoc supplies
`stdin` verbatim, including trailing newlines, without shell expansion.

Other scripts, including pipelines, multiple statements, dynamic arguments
and file redirections, go to the underlying shell unchanged.
