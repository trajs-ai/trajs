# @trajs/env-memenv

Memenv runs `bash -c SCRIPT` and `sh -c SCRIPT` in process with `unbash`.
Each sandbox has its own files, objects and command registry. The interpreter
does not look for missing programs on the host.

## Standard commands

This is the complete default set for inspecting files, searching text and
managing a working tree. Only the listed options and forms are supported.
Use short options before operands. Where applicable, combine flags or use
`--` to end option parsing. Long options, interactive terminal behavior,
permissions and links are outside the contract. A dash denotes stdin for
the readers and filters. Text examples use UTF-8, LF and C ordering.

| Command    | Tested options                                    | Supported use and limits                                                                                                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `basename` | —                                                 | One path and an optional literal suffix. No multiple-name mode.                                                                                                                                                                                                                                           |
| `dirname`  | —                                                 | One path, processed lexically. No multiple operands.                                                                                                                                                                                                                                                      |
| `pwd`      | —                                                 | Print the current directory. No logical or physical path switches.                                                                                                                                                                                                                                        |
| `ls`       | `-1 -a -A -d -l -R`                               | One entry per line, hidden entries, explicit paths and recursion. Long format reports type, name and byte size. Modes, owner, link counts and block totals are synthetic. No color, time sorting or human-readable sizes.                                                                                 |
| `find`     | `-maxdepth -name -size -type`                     | Zero or more roots, then one of each predicate in conjunction. Default root is `.`. Use a basename glob, type `f` or `d`, nonnegative depth and byte sizes such as `2c`, `+2c`, `-2c`. No boolean expressions, actions or traversal order guarantee.                                                      |
| `cat`      | `-n`                                              | Concatenate bytes, optionally numbering all lines across operands. No blank-line squeezing or character display modes.                                                                                                                                                                                    |
| `head`     | `-n -c -q`                                        | First ten lines by default. Choose lines or bytes, with a decimal count. A negative count omits the last N. No unit suffixes or legacy `-N` form.                                                                                                                                                         |
| `tail`     | `-n -c -q`                                        | Last ten lines by default. Choose lines or bytes. `+N` starts at position N, counting from one. No follow mode or unit suffixes.                                                                                                                                                                          |
| `wc`       | `-l -w -m -c`                                     | Newlines, words, Unicode characters and bytes in that order, with totals across files. Default columns are lines, words and bytes. Padding may vary. No maximum display width.                                                                                                                            |
| `grep`     | `-F -E -i -v -x -n -o -c -l -q -m -A -B -C -r -R` | One pattern, optional files, per-file match limit and line context. `-F` is literal. Basic and extended patterns use a JavaScript regex subset, without full POSIX classes, longest-match rules, PCRE or binary detection. Both recursive flags walk real sandbox entries. No include or exclude filters. |
| `cut`      | `-c -d -f -s`                                     | Select characters or fields with one-based lists and ranges. The delimiter is one byte, default tab. No byte mode, complement or output delimiter.                                                                                                                                                        |
| `sort`     | `-n -r -s -u -t -k -o`                            | Sort whole lines or one field using `-t CHAR -k N,N` or `-k N,Nn`. Supports stable, reverse, unique and file output. Decimal comparisons use JavaScript numbers. No locale, version sort or multiple keys.                                                                                                |
| `uniq`     | `-c -d -i -u`                                     | Compare adjacent lines from stdin or one file. No field skipping or output operand.                                                                                                                                                                                                                       |
| `tr`       | `-d -s`                                           | Translate, delete or squeeze stdin bytes. Use ASCII sets and ranges, `[:digit:]`, `[:blank:]`, octal, `\r`, `\n` and `\t`. No complement, set repetition or Unicode classes.                                                                                                                              |
| `echo`     | `-n -e -E`                                        | Join arguments with spaces. Escape mode supports `\n`, `\r`, `\t`, `\\`, ASCII `\xHH` and `\0NNN`. Other option-like words are literal.                                                                                                                                                                   |
| `printf`   | —                                                 | Repeat a format over arguments. Supports `%s`, `%.Ns` for ASCII strings, `%d` for decimal integers, `%0Nd`, `%b`, `%%` and the escapes above. No floats, shell quoting or dynamic widths.                                                                                                                 |
| `mkdir`    | `-p`                                              | Create one or more directories, optionally with parents. No mode setting.                                                                                                                                                                                                                                 |
| `rm`       | `-f -i -r -R`                                     | Remove files or trees. Interactive confirmation covers individual operands. EOF declines. No per-child recursive prompts or removal of the sandbox root.                                                                                                                                                  |
| `cp`       | `-f -n -r -R`                                     | Copy files or directory trees and merge into existing directories. Multiple sources require a directory. No attributes, link handling or archive mode.                                                                                                                                                    |
| `mv`       | `-f -n`                                           | Move files or trees and replace or skip existing files. Multiple sources require a directory. No directory merging or backups.                                                                                                                                                                            |

`du`, `stat`, `tee`, `touch`, `awk`, `sed`, `rg` and `jq` are outside this set.
The shell returns 127 for an unregistered command. Applications may register
their own commands when creating the layer.

## Running the compatibility tests

The command and shell cases are opt-in because they need host tools: from the
repository root, run `MEMENV_CLI=1 vp test env/packages/memenv/tests`. Without
`MEMENV_CLI=1` those files register no tests.
[The CLI harness](tests/cli.ts) runs every standard command and shell case twice
with the same fixtures and assertions. Each run gets a fresh directory or
sandbox through an Effect Layer providing `FileSystemEnv` and `ProcessEnv`.

- **coreutils** uses host commands directly on Ubuntu 26.10. On every other
  system, install the **uutils** multicall executable as `coreutils` on PATH.
  `coreutils --list` must include all 18 utilities other than `find` and `grep`.
  Also install GNU Bash 5+, GNU grep and GNU findutils. On macOS the harness
  recognizes the standard Homebrew locations for those three packages.
  A private PATH selects uutils for direct calls and external commands in
  scripts. Bash retains its builtins. Missing prerequisites fail the suite.
- **memenv** runs the same commands through the virtual process service.
  Tests use relative operands, with the actual workspace root for `pwd`.
  Host scripts run as the current user, so only run trusted fixtures.

[The contract tests](tests/commands/contract.test.ts) check the table against
the registry and the options exercised by runnable examples. The
[command suites](tests/commands/) also check byte output, status, diagnostics
and file changes. Diagnostics check the offending operand where applicable,
without requiring identical wording. [Bash](tests/bash.test.ts),
[expansion](tests/expansion.test.ts) and [device](tests/devices.test.ts)
cases share the same two backends. Tests of custom command registration,
service lifetimes and storage exercise memenv directly.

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
| File substitution `$(< f)`                                                                                                            | ❌      | use `$(cat < f)` to capture contents. Standalone `< f` and `$(< f; :)` produce no output       |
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

These paths are virtual and create no entries in the sandbox filesystem.
`cat`, `head`, `tail`, `grep`, `wc` and `cp` can read from `/dev/stdin` and
`/dev/null`. `cp` can also write to `/dev/stdout` and `/dev/null`.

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
