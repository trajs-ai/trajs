import { test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "./cli.ts";
import { expectResult } from "./sandbox.ts";

cli((run) => {
  test.each([
    {
      name: "short and long prefix matches remove one directory or the entire parent path",
      script: `path='src/release notes/index.md'
echo "\${path#*/}"
echo "\${path##*/}"
echo "$path"`,
      stdout: "release notes/index.md\nindex.md\nsrc/release notes/index.md\n",
    },
    {
      name: "short and long suffix matches strip one extension or all extensions",
      script: `file='backup 01.tar.gz'
echo "\${file%.*}"
echo "\${file%%.*}"`,
      stdout: "backup 01.tar\nbackup 01\n",
    },
    {
      name: "removal only matches at the requested end of the value",
      script: `path=src/tmp/report.csv.bak
echo "\${path#tmp/}"
echo "\${path%.csv}"
echo "\${path%/*}"`,
      stdout: "src/tmp/report.csv.bak\nsrc/tmp/report.csv.bak\nsrc/tmp\n",
    },
    {
      name: "a star can match an empty string or the entire value",
      script: `file=.env
printf '<%s>\\n' "\${file#*}" "\${file##*}" "\${file%*}" "\${file%%*}"`,
      stdout: "<.env>\n<>\n<.env>\n<>\n",
    },
    {
      name: "quoting the pattern variable makes its wildcard literal",
      script: `path='src/lib/main.ts'
prefix='src/*/'
echo "\${path#$prefix}"
echo "\${path#"$prefix"}"
path='src/*/test.ts'
echo "\${path#"$prefix"}"`,
      stdout: "main.ts\nsrc/lib/main.ts\ntest.ts\n",
    },
    {
      name: "a pattern combines a literal directory with a bracket expression and a wildcard",
      script: `root='build[1]'
for path in 'build[1]/v21/log' 'build[1]/vab/log'; do
  echo "\${path#"$root"/v[0-9]?/}"
done`,
      stdout: "log\nbuild[1]/vab/log\n",
    },
    {
      name: "only unquoted removal results undergo word splitting and pathname expansion",
      script: `echo a > a.log
echo b > b.log
value='logs:one two *.log'
printf '<%s>\\n' "\${value#logs:}" \${value#logs:}`,
      stdout: "<one two *.log>\n<one>\n<two>\n<a.log>\n<b.log>\n",
    },
    {
      name: "assigning index zero updates the scalar value of an array",
      script: `files=(first second)
echo "$files"
files[0]='new first'
echo "$files"`,
      stdout: "first\nnew first\n",
    },
    {
      name: "quoted array elements preserve spaces, empty arguments and literal wildcards",
      script: `echo data > actual.txt
files=('two words.txt' '' '*.txt')
for file in "\${files[@]}"; do echo "<$file>"; done`,
      stdout: "<two words.txt>\n<>\n<*.txt>\n",
    },
    {
      name: "unquoted array elements are split and expanded against the current directory",
      script: `files=('two words' '' '*.txt')
echo data > 'actual file.txt'
printf '<%s>\\n' \${files[@]}`,
      stdout: "<two>\n<words>\n<actual file.txt>\n",
    },
    {
      name: "clearing an array passes no arguments while an empty element passes one",
      script: `count() { echo "$#"; }
files=(old stale)
files=()
count "\${files[@]}"
files+=('')
count "\${files[@]}"`,
      stdout: "0\n1\n",
    },
    {
      name: "quoted star joins with the first IFS character while at preserves each argument",
      script: `parts=(src 'release notes' '' index.md)
IFS=/:
printf '<%s>\\n' "\${parts[*]}" "\${parts[@]}"`,
      stdout: "<src/release notes//index.md>\n<src>\n<release notes>\n<>\n<index.md>\n",
    },
    {
      name: "a glob in an array assignment captures the matching paths at assignment time",
      script: `echo b > b.txt
echo a > 'a file.txt'
files=(*.txt)
echo c > c.txt
cat "\${files[@]}"`,
      stdout: "a\nb\n",
    },
    {
      name: "arithmetic subscripts replace one element without changing the array length",
      script: `files=(first second third)
i=0
files[i+1]='new name'
echo "\${files[0]}:\${files[1]}:\${files[2]}"
echo "\${#files[@]}:\${#files[1]}"`,
      stdout: "first:new name:third\n3:8\n",
    },
    {
      name: "sparse arrays iterate in index order and append after the highest index",
      script: `files=()
files[7]=last
files[2]=first
files+=(next)
echo "\${#files[@]}:\${files[8]}"
printf '<%s>\\n' "\${files[@]}"`,
      stdout: "3:next\n<first>\n<last>\n<next>\n",
    },
    {
      name: "default values distinguish missing indices from empty elements",
      script: `files=(first '')
echo "\${files[1]-missing}:\${files[1]:-empty}:\${files[2]-missing}"`,
      stdout: ":empty:missing\n",
    },
    {
      name: "a subshell can replace and append elements without changing the parent array",
      script: `files=(one two)
(files[0]=changed; files+=(three); echo "\${files[@]}")
echo "\${files[@]}"`,
      stdout: "changed two three\none two\n",
    },
    {
      name: "prefix and suffix removal apply to each path without changing the source array",
      script: `files=('docs/first draft.md' src/lib/index.md README)
names=("\${files[@]##*/}")
printf '<%s>\\n' "\${names[@]%.md}"
echo "\${files[0]}"`,
      stdout: "<first draft>\n<index>\n<README>\ndocs/first draft.md\n",
    },
    {
      name: "a loop collects matching files and writes a copy beside each source",
      script: `echo first > 'a file.txt'
echo second > b.txt
echo skip > c.txt
files=()
for file in *.txt; do
  if [[ $file != c.txt ]]; then files+=("$file"); fi
done
for file in "\${files[@]}"; do
  cat "$file" > "\${file%.txt}.bak"
done
cat 'a file.bak' b.bak && test ! -e c.bak`,
      stdout: "first\nsecond\n",
    },
  ])("$name", async ({ script, stdout }) => {
    expectResult(await run(Memenv.runShell(script)), stdout);
  });
});
