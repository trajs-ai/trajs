# @trajs/envirt-cli

Run `envirt` after installation or `vpx ./envirt/apps/cli/src/bin.ts` from the
repository root. Each invocation starts a virtual Bash session with a temporary
filesystem and the [bundled commands](../../packages/core/README.md#bundled-commands).

```console
envirt> mkdir demo && cd demo
envirt> greeting=hello
envirt> echo "$greeting $PWD"
hello /demo
envirt> exit
```

Use ↑ and ↓ for history, Ctrl+C to cancel the current line or command, and
Ctrl+D on an empty line to leave. Files are removed when the session ends.

Each line is a complete script. Piped input runs without prompts. Commands
receive EOF on stdin unless you supply input with a pipeline or redirection.
EOF returns the last command's status. Use `exit 7` to choose an exit code.
