# @trajs/env-memenv

In-memory platform implementation. The `bash`/`sh` commands are executed by an
in-process interpreter built on `unbash`, covering a common subset of bash.
The tables below list what that subset supports; the interpreter lives in
`src/internal/bash/` and the builtins (`read`, `export`, ...) in
`src/internal/bash/builtins.ts`.

## Syntax support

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
| Remove/replace/slice/case/`@` transforms: `#` `%` `/` `:` `^` `@`                                                                     | ❌      | same                                                                                           |
| Indirect reference `${!x}`, array subscript `${a[0]}`                                                                                 | ❌      | same                                                                                           |
| Command substitution `$(...)`, backticks                                                                                              | ✅      | trailing newlines stripped; runs in a subshell                                                 |
| Process substitution `<(cmd)` `>(cmd)`, extglob `@(...)`                                                                              | ❌      | rejected at parse time                                                                         |
| Arithmetic expansion `$(( ))` and `(( ))` command                                                                                     | ✅      | 64-bit signed integers, overflow wraps                                                         |
| Arithmetic operators `+ - * / % ** << >> & \| ^`, comparisons, `!` `~`, `++` `--`, ternary, comma, assignment and compound assignment | ✅      | division by 0 and negative exponents fail                                                      |
| Base prefixes `0x`, octal `0n`                                                                                                        | ✅      | arbitrary bases like `2#101` ❌                                                                |
| Floating point and other non-integer operands                                                                                         | ❌      | fails with `unsupported non-integer arithmetic operand`                                        |
| Brace expansion `{n..m}`                                                                                                              | ✅      | integer ranges only                                                                            |
| Brace expansion `{1..10..2}`, `{a,b}`, forms with prefix/suffix                                                                       | ❌      | fails with `unsupported brace expansion` during field expansion; treated literally in patterns |
| Globs `*` `?` `[...]` `[!...]`                                                                                                        | ✅      | sorted by name, dotfiles not matched, unmatched pattern stays literal                          |
| `**` recursive glob                                                                                                                   | ❌      | handled as a single-segment `*`                                                                |
| Tilde `~` expansion                                                                                                                   | ❌      | stays literal                                                                                  |
| Word splitting and `IFS`                                                                                                              | ⚠️      | default `IFS` (` \t\n`) and empty `IFS` only; custom `IFS` fails with `unsupported custom IFS` |

### Commands and compound commands

| Feature                                                       | Support | Notes                                                                                                                                     |
| ------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Variable assignment, `+=` append, prefix temporary assignment | ✅      | assignments persist when they form a statement with no command                                                                            |
| Array assignment `a=(1 2)`, `a+=(3)`, `a[0]=x`                | ❌      | fails with `unsupported array assignment`                                                                                                 |
| Pipelines `\|`, `\|&`, `!` negation, `&&`/`\|\|`              | ✅      | exit status is the last stage's; each stage runs on a subshell state so variable changes do not reach the parent                          |
| `time` prefix                                                 | ⚠️      | parsed but ignored, no timing output                                                                                                      |
| Background execution `&`                                      | ❌      | rejected at parse time with `unsupported background command`                                                                              |
| Subshell `( )`, brace group `{ }`                             | ✅      | a subshell copies directory, variables and functions                                                                                      |
| `if`/`elif`/`else`/`fi`                                       | ✅      |                                                                                                                                           |
| `while`, `until`                                              | ✅      |                                                                                                                                           |
| `for name in ...`, `for name` without wordlist                | ✅      | without a wordlist iterates the positional parameters                                                                                     |
| C-style `for ((...))`                                         | ✅      |                                                                                                                                           |
| `case` with `;;`, `;&`, `;;&`                                 | ✅      | patterns support `*` `?` `[...]` `[!...]`                                                                                                 |
| `select`, `coproc`                                            | ❌      | fails with `unsupported command`                                                                                                          |
| Functions: `f() { }`, `function f { }`, recursion, `return`   | ✅      | call sets positional parameters and restores them on return                                                                               |
| Function-local `local` variables                              | ❌      | no `local` command, variables are global                                                                                                  |
| `break [n]`, `continue [n]`                                   | ✅      | clamped to enclosing loop depth; a function only affects its own loops                                                                    |
| Conditional expression `[[ ... ]]`                            | ✅      | `=` `==` `!=` (wildcard patterns on the right), `<` `>` lexicographic, `-n -z -v -e -a -f -d -s`, `-eq` and friends, `&&` `\|\|` `!` `()` |
| Regex match `[[ x =~ re ]]`                                   | ❌      | rejected at parse time with `unsupported operator: =~`                                                                                    |
| Other `[[ ]]` unary operators (e.g. `-L`, `-p`)               | ❌      | fails with `unsupported test operator`                                                                                                    |
| `test` / `[` command                                          | ⚠️      | 0/1/2/3 arguments plus leading `!`; `-a`/`-o` compound expressions and 4+ arguments fail with `unsupported test expression`               |

### Redirection

| Feature                                           | Support | Notes                                                                                         |
| ------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| `>` `>\|` truncate, `>>` append, `<` read a file  | ✅      |                                                                                               |
| `&>` `&>>` redirecting both stdout and stderr     | ✅      |                                                                                               |
| Here-string `<<<`                                 | ✅      |                                                                                               |
| Here-doc `<<`, `<<-`                              | ✅      | unquoted delimiter expands variables and command substitution; quoted delimiter stays literal |
| Descriptor duplication `1>&2`, `2>&1`             | ✅      | target must be 1 or 2                                                                         |
| `/dev/null`                                       | ✅      | reads return EOF and writes discard data                                                      |
| `</dev/stdin`, `>/dev/stdout`, `2>/dev/stdout`    | ✅      | use the current streams in left-to-right redirection order                                    |
| Closing a descriptor `>&-`, `<&n`                 | ❌      | fails with `unsupported redirection`                                                          |
| Read-write redirection `<>`                       | ❌      | same                                                                                          |
| Descriptors 3 and up `3> file`, `exec {fd}> file` | ❌      | fails with `unsupported descriptor` or `unsupported redirection`                              |

These paths are virtual and create no entries in the sandbox filesystem.
`cat`, `head`, `tail`, `grep`, `wc` and `cp` can read from `/dev/stdin` and
`/dev/null`. `cp` can also write to `/dev/stdout` and `/dev/null`.

### Builtins and environment

| Feature                                                                                                           | Support | Notes                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `cd`, `cd -`, no argument goes to `HOME`                                                                          | ✅      |                                                                                                                                        |
| `export name=value`, `export name+=value`                                                                         | ✅      | exported variables reach subshells and the `bash -c` environment                                                                       |
| `:` `true` `false`                                                                                                | ✅      |                                                                                                                                        |
| `exit [n]`, `return [n]`                                                                                          | ✅      | exit status truncated to 8 bits                                                                                                        |
| `read [-r]`, multiple names, writes `REPLY` with no name                                                          | ✅      | options such as `-p` and custom `IFS` are unsupported (fails with `unsupported custom IFS`)                                            |
| `test`, `[`                                                                                                       | ✅      | see the table above                                                                                                                    |
| `bash -c SCRIPT`, `sh -c SCRIPT`                                                                                  | ✅      | other options (e.g. `-lc`) fail with `expected -c SCRIPT`; nested invocations work                                                     |
| `unset` `shift` `set` `declare` `readonly` `local` `eval` `source`/`.` `trap` `let` `command` `shopt` `export -f` | ❌      | not implemented, fails with `command not found` or `not a valid identifier`                                                            |
| `printf` `echo` `pwd` `cat` `head` `tail` `mkdir` `rm` `cp` `mv` `ls` `find` `du` `wc` `grep`                     | ⚠️      | provided as regular commands over the in-memory filesystem (see `src/internal/commands/`), not bash builtins, with simplified behavior |
| Exit status conventions                                                                                           | ✅      | 2 for syntax errors and unsupported features, 127 for a missing command                                                                |
| `$$`, `$RANDOM`, `$LINENO`                                                                                        | ❌      | not set, expand to empty                                                                                                               |
