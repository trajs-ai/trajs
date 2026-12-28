import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, "../../../../references/atif"));
const spec = join(root, "spec/v2.0");
const output = import.meta.dirname;

execFileSync(process.execPath, [join(root, "scripts/validate-spec.mjs")], { stdio: "inherit" });

copyFileSync(join(root, "LICENSE"), join(output, "LICENSE"));

for (const name of ["common-defs", "canonical-actions", "atif-record"]) {
  const file = name + ".schema.json";
  copyFileSync(join(spec, "schema", file), join(output, file));
}

const conformance = join(root, "conformance");

copyFileSync(join(conformance, "rules.json"), join(output, "rules.json"));

function metadata(directory) {
  const file = join(directory, "case.json");

  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

const valid = [];
const invalid = [];

for (const mode of ["events", "trajectories"]) {
  const file = mode === "events" ? "input.atif-e.jsonl" : "input.atif.jsonl";

  for (const group of ["valid", "invalid"]) {
    const suite = `v2/${mode}/${group}`;
    const directory = join(conformance, suite);

    for (const name of readdirSync(directory).sort()) {
      const id = suite + "/" + name;
      const path = join(directory, name);
      const text = readFileSync(join(path, file), "utf8");
      const { rules = [] } = metadata(path);
      const cases = group === "valid" ? valid : invalid;
      cases.push({ id, rules, text });
    }
  }
}

for (const file of readdirSync(join(spec, "examples")).sort()) {
  if (!file.endsWith(".jsonl")) continue;
  const id = "spec/v2.0/examples/" + file;
  valid.push({ id, rules: [], text: readFileSync(join(root, id), "utf8") });
}

const reader = [];
const directory = join(conformance, "v2/reader");

for (const name of readdirSync(directory).sort()) {
  const path = join(directory, name);
  const { rules = [], allow_unknown_meta_fields = false } = metadata(path);
  const files = readdirSync(path).filter((file) => file.startsWith("input."));

  if (files.length !== 1) throw new Error(`Expected one reader input in ${path}`);

  const input = readFileSync(join(path, files[0]), "utf8");
  const expected = readFileSync(join(path, files[0].replace("input.", "expected.")), "utf8");
  reader.push({ id: "v2/reader/" + name, rules, allow_unknown_meta_fields, input, expected });
}

writeFileSync(join(output, "reader.json"), JSON.stringify(reader, null, 2) + "\n");

writeFileSync(join(output, "records.json"), JSON.stringify({ valid, invalid }, null, 2) + "\n");

execFileSync("vp", ["fmt", output], { stdio: "inherit" });
