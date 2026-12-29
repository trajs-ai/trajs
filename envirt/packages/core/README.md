# @trajs/envirt

Run Bash scripts and registered Effect commands through `@trajs/env`'s
`CommandEnv` and `ProcessEnv`. The interpreter runs in the current process. It only resolves
builtins, functions, `bash`, `sh` and commands registered with `Bash.layer`.
There is no lookup on the host PATH. Use `Bash.runShell` for shell builtins
such as `echo`, `printf` and `pwd`. Direct `ProcessEnv.spawn` calls can run
`bash`, `sh` and registered commands.

## Running a script

```ts
import { FileHandleEnv, FileSystemEnv } from "@trajs/env";
import { Bash } from "@trajs/envirt";
import { Effect, Layer } from "effect";

const files = FileHandleEnv.layerMemory.pipe(Layer.provideMerge(FileSystemEnv.layerMemory));
const shell = Bash.layer().pipe(Layer.provide(files));

const result = await Bash.runShell("echo ready > log; read -r line < log; echo $line").pipe(
  Effect.provide(shell),
  Effect.runPromise,
);

console.log(new TextDecoder().decode(result.stdout)); // ready
```

Provide the same backing store for both services. `FileSystemEnv` supplies
metadata, directory listings and input streams. `FileHandleEnv` opens output
files in write or append mode for the lifetime of a redirection. Providing
the layer once around several calls shares their files. Each `Bash.runShell`
call gets fresh variables and a working directory, which defaults to `/`.

## Bash sessions

`Bash.layer` provides `CommandEnv`, `ProcessEnv` and `Bash.Sessions`. Open a session
inside an Effect scope to run several complete scripts in the same shell.
Use the `shell` layer from the example above.

```ts
const result = await Effect.gen(function* () {
  const session = yield* Bash.openSession();

  yield* session.run("mkdir work && cd work; x=ok; export BUILD=42; false");

  return yield* session.run('echo "$? $PWD $x $BUILD"');
}).pipe(Effect.scoped, Effect.provide(shell), Effect.runPromise);

console.log(new TextDecoder().decode(result.stdout)); // "1 /work ok 42\n"
```

`Bash.openSession({ directory, environment })` sets the initial directory and
exported variables. Each session owns its directory, variables, export flags,
arrays, functions and last status. Sessions on the same layer share files and
registered commands. A nested `bash -c` starts a fresh shell with the current
directory and exported variables.

- `session.run(script)` sends EOF to stdin and returns a `CommandEnv.Result`.
- `session.spawn(script)` returns a scoped `ProcessEnv.ProcessHandle`. Use it
  for streaming input or output. Drain stdout and stderr concurrently with
  waiting for exit. Each script has its own streams and redirections.
- `yield* session.isClosed` reports whether the shell exited or its scope closed.
  It leaves the last status and pending scripts untouched.
- Scripts execute one at a time within a session. A script waiting on input
  or a full output pipe holds up later scripts. Running `handle.cancel` stops that
  script and leaves the session available.

Each script compiles before it runs. Syntax errors set `$?` to 2. Runtime
errors can leave earlier changes in place. A nonzero status keeps the session
open. An explicit `exit` in the session shell ends it, including `exit 0`.
Closing the session's scope or the layer stops running and queued scripts.
Further calls fail with `EnvirtProcessFailed` wrapping `ProcessUnavailable`.
Session state lives in memory for the lifetime of the session.

## Registering commands

```ts
import { Bash, Command } from "@trajs/envirt";
import { Effect, Stdio } from "effect";

const copy = Command.make("copy", {
  run: () => Stdio.Stdio.use((io) => Command.write(io.stdin)).pipe(Effect.as(0)),
});

const shell = Bash.layer({ commands: [copy] });
```

A registered command receives expanded arguments, the working directory
and exported variables. Declare any extra services in `dependencies` and
provide them to the layer. The runtime supplies the current `Stdio`, command
scope, virtual `CommandEnv`, `ProcessEnv` and `Bash.Sessions`. Commands run as trusted code
with their own access to the host. The interpreter does not isolate arbitrary
JavaScript.

For WASI Preview 1 programs, add `Command.wasm("sed", path)` to the same
`commands` array as `copy`. The path points to a module on the host.
`NodeBash.layer` and `BunBash.layer` supply the `Command.Wasi` service.
When using `Bash.layer` directly, provide that service alongside the files.

## Git repositories

`Bash.layer()` includes a `git` command backed by `isomorphic-git` and the
provided virtual filesystem.

```bash
git clone --depth 1 https://github.com/octocat/Hello-World.git /hello
cd /hello
git status
git log --oneline
ls
```

The command supports `init`, `clone [--depth N] <url> [directory]`,
`add <path>`, `commit -m <message>`, `status` and `log [--oneline]`. Commit
author values come from `GIT_AUTHOR_NAME` and `GIT_AUTHOR_EMAIL`, then `USER`,
then `envirt` defaults. `clone` uses the virtual filesystem for the checkout
and the platform fetch implementation for HTTP.

For direct Effect use, `Git.client` binds `FileSystemEnv` once and lifts
operations into Effect.

```ts
import { FileSystemEnv } from "@trajs/env";
import { Git } from "@trajs/envirt";
import { Effect } from "effect";

const result = await Effect.gen(function* () {
  const git = yield* Git.client;
  return yield* git.listBranches({ dir: "/repo" });
}).pipe(Effect.provide(FileSystemEnv.layerMemory), Effect.runPromise);
```

The client maps `FileSystemError` values to Node compatible error codes and
wraps git failures in `Git.GitError`. Symlink operations are currently
unavailable because `FileSystemEnv` has no symlink primitives.

### Host platforms

`Bash.makeHostLayer(host, wasi)` builds the layer factory used by
`NodeBash.layer` and `BunBash.layer`. The host layer supplies Effect's
`FileSystem` and `Path`. Each build creates a private temporary directory
and passes its absolute path to `wasi` to build a `Command.Wasi` layer.
The virtual filesystem, open handles and WASI programs share that directory
until the layer closes.

## Bundled commands

`Bash.layer()` already includes `ls`, `cat`, `mkdir`, `mktemp`, `rm`, `mv` and `cp`.
Pass `Command.coreutils` to register the additional commands together.

```ts
import { Bash, Command } from "@trajs/envirt";
import { NodeBash } from "@trajs/envirt-platform-node";
import { Effect } from "effect";

const shell = NodeBash.layer({ commands: Command.coreutils });
const result = await Bash.runShell(`
  mkdir work && cd work
  printf 'old\\nabc\\n' > notes
  sed -i 's/old/new/' notes
  rg -n new . | head -n 1
`).pipe(Effect.provide(shell), Effect.runPromise);

console.log(new TextDecoder().decode(result.stdout)); // "./notes:1:new\n"
```

| Commands                    | Implementation                                      |
| --------------------------- | --------------------------------------------------- |
| `head`, `tail`, `wc`        | TypeScript streams over the virtual files and stdin |
| `cut`, `sort`, `tr`, `uniq` | Official uutils coreutils WASI Preview 1 release    |
| `diff`, `grep`, `sed`       | Built from uutils release sources                   |
| `rg`                        | Built from ripgrep with PCRE2                       |
| `tsc`                       | Official TypeScript WASI Preview 1 compiler         |
| `ts`                        | TypeScript checking and execution in QuickJS        |
| `js`                        | QuickJS over the virtual files                      |

`head` and `tail` support line and byte counts (`-n`, `-c`), `-q` and `-v`.
`tail` reads to EOF without following files. `wc` counts newlines, words
separated by ASCII whitespace and bytes (`-lwc`). Use `rg pattern` to search
the current directory and `rg pattern -` to search piped input.

The [WASM modules](./wasm/README.md) ship with this package. Both
`NodeBash.layer` and `BunBash.layer` can run them without downloading tools.

### Temporary files

`Bash.layer()` creates `/tmp` and `/var/tmp` in the supplied filesystem and
keeps existing contents. Shells export `TMPDIR`, `TMP` and `TEMP`. Missing
values default to the first nonempty value in that order, or `/tmp`.
Create custom directories before using them. Direct `ProcessEnv.spawn` calls
receive the defaults when the caller omits `environment`.

```bash
d=$(mktemp -d) && f=$(mktemp -p "$d" log.XXXXXX) && echo ok > "$f" && cat "$f" && rm -rf "$d"
```

`mktemp` creates an empty file and prints its path. With no template it uses
`tmp.XXXXXXXXXX` in the temporary directory. An explicit template is relative
to the working directory unless absolute or used with `-p DIR`, `--tmpdir[=DIR]`
or `-t`. Use at least three consecutive `X` characters in the final component.
Use `-d` for directories, `--suffix=.txt` to append a suffix, `-q` to silence
creation errors and `-u` to print a name without reserving it.

Files and directories created by scripts stay on the shared filesystem until
removed. The memory and host directory layers support exclusive file creation.
Custom filesystems must implement `createFile` with the same guarantee for
`mktemp` and `fs.makeTempFile` to create files.

### TypeScript and QuickJS

`ts main.ts` strictly type checks the entry and its imports before running
the emitted JavaScript in QuickJS. It uses fixed compiler options independent
of `tsconfig.json`. Use explicit relative imports such as `import "./lib.ts"`.
If compilation fails, `ts` returns the compiler's status without running any
code. Each invocation creates a private output directory under the selected
temporary directory and removes it on exit.

`tsc` runs the TypeScript Go compiler through `Command.Wasi`. It uses the
virtual working directory to find `tsconfig.json` and preserves the compiler's
exit status and output streams. Type errors appear on stdout.

`js dist/main.js` runs a small ES module in a fresh QuickJS context in the
interpreter process. Use explicit relative paths like `import "./lib.js"` for
static imports from the virtual filesystem. Dynamic imports, package resolution,
Node APIs and timers are outside the supported scope. Top-level `await` can
use guest microtasks and the file operations below. If the entry fails or stays
pending after both queues drain, the command exits 1 with a diagnostic on stderr.

Each invocation has a 64 MiB QuickJS memory limit and a 10-second execution
budget checked cooperatively. Synchronous code can block the interpreter until
QuickJS checks the budget. `console.log` and `console.error` join arguments with
spaces and buffer up to 64 KiB in call order before writing to stdout and stderr.

#### Script files

`js` and `ts` provide a global `fs` backed by the shell's `FileSystemEnv`.
Relative paths start at the shell's current directory, even when the script
lives in a subdirectory. Absolute paths start at the filesystem root provided
by the layer. `ts` includes the types for `fs` automatically. Standalone `tsc`
uses the project's own declarations.

```ts
const text = await fs.readTextFile("input.txt");
await fs.writeTextFile("output.txt", text.toUpperCase());

for await (const entry of fs.readDir(".")) {
  if (entry.isFile && entry.name === "output.txt") console.log(entry.name);
}
```

The API follows [Deno's file system conventions](https://docs.deno.com/api/deno/file-system/)
for string paths. Use `await` for file operations and `for await` for directory entries.

| Method                                            | Behavior                                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `readTextFile(path)`, `writeTextFile(path, text)` | Read or replace a UTF-8 text file.                                                                    |
| `readFile(path)`, `writeFile(path, bytes)`        | Read or replace a file as a `Uint8Array`.                                                             |
| `mkdir(path, options?)`, `remove(path, options?)` | Create a directory or remove an entry. Pass `{ recursive: true }` to create parents or remove a tree. |
| `makeTempFile(options?)`, `makeTempDir(options?)` | Create a file or directory and return its absolute path. Options are `dir`, `prefix` and `suffix`.    |
| `rename(oldPath, newPath)`                        | Move a file or directory.                                                                             |
| `readDir(path)`                                   | Iterate over a directory snapshot with `name`, `isFile` and `isDirectory`.                            |
| `stat(path)`                                      | Return `isFile`, `isDirectory`, `size` in bytes and `mtime` as a `Date` or `null`.                    |

Writes create missing files and require an existing parent directory.
Operations run in order. Use `try`/`catch` to handle filesystem errors.

## Errors

`Bash.layer` fails with `EnvirtError` for invalid, reserved or duplicate
command names. `Bash.runShell` wraps a failed process operation in
`EnvirtProcessFailed`, preserving the underlying `ProcessError` in
`error.reason.cause`. Direct `CommandEnv` and `ProcessEnv` calls retain the standard environment
error contract. A script that runs and exits unsuccessfully returns its exit
status and stderr, including syntax errors (2) and missing commands (127).

## Syntax support

Each `bash -c` or `sh -c` invocation compiles its entire script before running
the first command. Unsupported syntax returns status 2 even inside an uncalled
function, a skipped branch or a nested command substitution. For example,
`echo before > marker; if false; then echo ${a:=x}; fi` leaves `marker` untouched.

Variable lookup, command lookup, branch selection and I/O happen at execution
time. Runtime failures can leave earlier changes in place. A nested `bash -c`
compiles its own script when invoked. The selected command handles its options
after argument expansion.

When upgrading `unbash`, review optional fields and changes to how the parser
represents syntax. Exhaustive matches catch new union members, but cannot
detect a new meaning for an existing combination of nodes. Compare such cases
with Bash using stdout, stderr, exit status and the resulting files.

Legend: ✅ supported, ⚠️ partial, ❌ unsupported.

### Words and expansions

| Feature                                                                                                                               | Support | Notes                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| Comments, newlines, `;`, `\` line continuation                                                                                        | ✅      |                                                                                                |
| Single quotes, double quotes, backslash escapes, adjacent quote concatenation                                                         | ✅      |                                                                                                |
| `$'...'` ANSI-C quoting, `$"..."` locale translation                                                                                  | ✅      | ANSI-C escapes are decoded; locale strings expand like double quotes                           |
| Variable expansion `$x`, `${x}`                                                                                                       | ✅      |                                                                                                |
| Special parameters `$?` `$PWD` `$0` `$#` `$*` `$@`, positional `$1` and up                                                            | ✅      | `$*` joins expanded values with the first `IFS` character                                      |
| `${#x}` length, `${#@}` `${#*}`                                                                                                       | ✅      |                                                                                                |
| `${x:-y}` `${x-y}` `${x:+y}` `${x+y}`                                                                                                 | ✅      | only these four Default operators                                                              |
| `${x:=y}` `${x=y}` `${x?y}` `${x:?y}`                                                                                                 | ❌      | fails with `unsupported expansion`                                                             |
| Prefix and suffix removal `${x#pattern}`, `${x##pattern}`, `${x%pattern}`, `${x%%pattern}`                                            | ✅      | Shortest or longest match, including element-wise removal from `${a[@]}`                       |
| Replace, slice, case and `@` transforms                                                                                               | ❌      | Unsupported expansion                                                                          |
| Indirect reference `${!x}`                                                                                                            | ❌      | Unsupported expansion                                                                          |
| Command substitution `$(...)`, backticks                                                                                              | ✅      | trailing newlines stripped; runs in a subshell                                                 |
| File substitution `$(< f)`                                                                                                            | ❌      | Standalone `< f` and `$(< f; :)` produce no output                                             |
| Process substitution `<(cmd)` `>(cmd)`, extglob `@(...)`                                                                              | ❌      | rejected during compilation                                                                    |
| Arithmetic expansion `$(( ))` and `(( ))` command                                                                                     | ✅      | 64-bit signed integers, overflow wraps                                                         |
| Arithmetic operators `+ - * / % ** << >> & \| ^`, comparisons, `!` `~`, `++` `--`, ternary, comma, assignment and compound assignment | ✅      | division by 0 and negative exponents fail                                                      |
| Base prefixes `0x`, octal `0n`                                                                                                        | ✅      | arbitrary bases like `2#101` ❌                                                                |
| Floating point and other non-integer operands                                                                                         | ❌      | fails with `unsupported non-integer arithmetic operand`                                        |
| Brace expansion `{n..m}`                                                                                                              | ✅      | integer ranges only                                                                            |
| Brace expansion `{1..10..2}`, `{a,b}`, forms with prefix/suffix                                                                       | ❌      | rejected in arguments and redirect targets, literal in patterns                                |
| Globs `*` `?` `[...]` `[!...]`                                                                                                        | ✅      | sorted by name, dotfiles skipped, unmatched patterns stay literal. Brackets must be static     |
| `**` recursive glob                                                                                                                   | ❌      | handled as a single-segment `*`                                                                |
| Tilde `~` expansion                                                                                                                   | ❌      | unquoted tilde prefixes are rejected, quoted and escaped tildes stay literal                   |
| Word splitting and `IFS`                                                                                                              | ⚠️      | default `IFS` (` \t\n`) and empty `IFS` only; custom `IFS` fails with `unsupported custom IFS` |

### Commands and compound commands

| Feature                                                                                     | Support | Notes                                                                                                                                     |
| ------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Variable assignment, `+=` append, prefix temporary assignment                               | ✅      | assignments persist when they form a statement with no command                                                                            |
| Indexed arrays `a=(1 2)`, `a+=(3)`, `a[i+1]=x`, `${a[0]}`, `${a[@]}`, `${a[*]}`, `${#a[@]}` | ⚠️      | Nonnegative integer subscripts, sparse arrays and quoted elements. No associative arrays or temporary array bindings.                     |
| Pipelines `\|`, `\|&`, `!` negation, `&&`/`\|\|`                                            | ✅      | exit status is the last stage's; each stage runs on a subshell state so variable changes do not reach the parent                          |
| `time` prefix                                                                               | ❌      | rejected during compilation                                                                                                               |
| Background execution `&`                                                                    | ❌      | rejected during compilation with `unsupported background command`                                                                         |
| Subshell `( )`, brace group `{ }`                                                           | ✅      | a subshell copies directory, variables and functions                                                                                      |
| `if`/`elif`/`else`/`fi`                                                                     | ✅      |                                                                                                                                           |
| `while`, `until`                                                                            | ✅      |                                                                                                                                           |
| `for name in ...`, `for name` without wordlist                                              | ✅      | without a wordlist iterates the positional parameters                                                                                     |
| C-style `for ((...))`                                                                       | ✅      |                                                                                                                                           |
| `case` with `;;`, `;&`, `;;&`                                                               | ✅      | patterns support `*` `?` `[...]` `[!...]`                                                                                                 |
| `select`, `coproc`                                                                          | ❌      | fails with `unsupported command`                                                                                                          |
| Functions: `f() { }`, `function f { }`, recursion, `return`                                 | ✅      | call sets positional parameters and restores them on return                                                                               |
| Function-local `local` variables                                                            | ❌      | no `local` command, variables are global                                                                                                  |
| `break [n]`, `continue [n]`                                                                 | ✅      | clamped to enclosing loop depth; a function only affects its own loops                                                                    |
| Conditional expression `[[ ... ]]`                                                          | ✅      | `=` `==` `!=` (wildcard patterns on the right), `<` `>` lexicographic, `-n -z -v -e -a -f -d -s`, `-eq` and friends, `&&` `\|\|` `!` `()` |
| Regex match `[[ x =~ re ]]`                                                                 | ❌      | rejected during compilation with `unsupported operator: =~`                                                                               |
| Other `[[ ]]` unary operators (e.g. `-L`, `-p`)                                             | ❌      | fails with `unsupported test operator`                                                                                                    |
| `test` / `[` command                                                                        | ⚠️      | 0/1/2/3 arguments plus leading `!`; `-a`/`-o` compound expressions and 4+ arguments fail with `unsupported test expression`               |

### Redirection

| Feature                                           | Support | Notes                                                                       |
| ------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| `>` `>\|` truncate, `>>` append, `<` read a file  | ✅      |                                                                             |
| `&>` `&>>` redirecting both stdout and stderr     | ✅      |                                                                             |
| Here-string `<<<`                                 | ✅      |                                                                             |
| Here-doc `<<`, `<<-`                              | ✅      | a closing delimiter is required. Quoting the delimiter suppresses expansion |
| Descriptor duplication `1>&2`, `2>&1`             | ✅      | target must be 1 or 2                                                       |
| `/dev/null`                                       | ✅      | reads return EOF and writes discard data                                    |
| `</dev/stdin`, `>/dev/stdout`, `2>/dev/stdout`    | ✅      | use the current streams in left-to-right redirection order                  |
| Closing a descriptor `>&-`, `<&n`                 | ❌      | fails with `unsupported redirection`                                        |
| Read-write redirection `<>`                       | ❌      | same                                                                        |
| Descriptors 3 and up `3> file`, `exec {fd}> file` | ❌      | fails with `unsupported descriptor` or `unsupported redirection`            |

### Builtins and environment

| Feature                                                                                                           | Support | Notes                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `cd`, `cd -`, no argument goes to `HOME`                                                                          | ✅      |                                                                                             |
| `export name=value`, `export name+=value`                                                                         | ✅      | exported variables reach subshells and the `bash -c` environment                            |
| `:` `true` `false`                                                                                                | ✅      |                                                                                             |
| `exit [n]`, `return [n]`                                                                                          | ✅      | exit status truncated to 8 bits                                                             |
| `read [-r]`, multiple names, writes `REPLY` with no name                                                          | ✅      | options such as `-p` and custom `IFS` are unsupported (fails with `unsupported custom IFS`) |
| `test`, `[`                                                                                                       | ✅      | see the table above                                                                         |
| `bash -c SCRIPT`, `sh -c SCRIPT`                                                                                  | ✅      | other options (e.g. `-lc`) fail with `expected -c SCRIPT`; nested invocations work          |
| `unset` `shift` `set` `declare` `readonly` `local` `eval` `source`/`.` `trap` `let` `command` `shopt` `export -f` | ❌      | not implemented, fails with `command not found` or `not a valid identifier`                 |
| Exit status conventions                                                                                           | ✅      | 2 for syntax errors and unsupported features, 127 for a missing command                     |
| `$$`, `$!`, `$-`                                                                                                  | ❌      | rejected during compilation                                                                 |
| `$RANDOM`, `$LINENO`                                                                                              | ❌      | ordinary variables with no automatic value                                                  |
