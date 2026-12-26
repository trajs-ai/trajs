# @trajs/envirt

Run Bash scripts and registered Effect commands through `@trajs/env`'s
`ProcessEnv`. The interpreter runs in the current process. It only resolves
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
the layer once around several calls shares their files. Each shell invocation
gets fresh variables and a working directory, which defaults to `/`.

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
scope and virtual `ProcessEnv`. Commands run as trusted code with their own
access to the host. The interpreter does not isolate arbitrary JavaScript.

For WASI Preview 1 programs, add `Command.wasm("sed", path)` to the same
`commands` array as `copy`. The path points to a module on the host.
`NodeBash.layer` and `BunBash.layer` supply the `Command.Wasi` service.
When using `Bash.layer` directly, provide that service alongside the files.

## File commands

`Bash.layer()` already includes `ls`, `cat`, `mkdir`, `rm`, `mv` and `cp`.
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

`head` and `tail` support line and byte counts (`-n`, `-c`), `-q` and `-v`.
`tail` reads to EOF without following files. `wc` counts newlines, words
separated by ASCII whitespace and bytes (`-lwc`). Use `rg pattern` to search
the current directory and `rg pattern -` to search piped input.

The [WASM modules](./wasm/README.md) ship with this package. Both
`NodeBash.layer` and `BunBash.layer` can run them without downloading tools.

## Errors

`Bash.layer` fails with `EnvirtError` for invalid, reserved or duplicate
command names. `Bash.runShell` wraps a failed process operation in
`EnvirtProcessFailed`, preserving the underlying `ProcessError` in
`error.reason.cause`. Direct `ProcessEnv` calls retain the standard environment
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
