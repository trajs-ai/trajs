import { assert, beforeAll, describe, expect, it } from "vite-plus/test";

import * as Atif from "#/index.ts";

import fixtures from "./fixtures/records.json" with { type: "json" };
import registry from "./fixtures/rules.json" with { type: "json" };

type Format = "v2_events" | "v2_trajectories";

interface Finding {
  readonly rule_id: keyof typeof registry.rules;
  readonly severity: "INFO" | "WARNING" | "ERROR";
}

type Validate = (
  text: string,
  format?: Format,
) => ReadonlyArray<Finding> | Promise<ReadonlyArray<Finding>>;

const categories = new Set(["framing", "identity", "ordering", "semantics"]);

const rules = Object.entries(registry.rules).flatMap(([id, rule]) =>
  categories.has(rule.category) ? [id] : [],
);

it("covers every registered v2 validation rule", () => {
  const cases = [...fixtures.valid, ...fixtures.invalid];
  const covered = new Set(cases.flatMap((fixture) => fixture.rules));

  expect(covered).toEqual(new Set(rules));

  for (const fixture of fixtures.invalid) {
    expect(fixture.rules.length, fixture.id).toBeGreaterThan(0);
  }
});

function check(
  findings: ReadonlyArray<Finding>,
  valid: boolean,
  expected: string[],
  newer: boolean,
) {
  const actual = new Set(findings.map((finding) => finding.rule_id));
  const hasErrors = findings.some((finding) => finding.severity === "ERROR");

  expect(hasErrors, JSON.stringify(findings)).toBe(!valid);

  for (const { rule_id, severity } of findings) {
    expect(rules).toContain(rule_id);
    expect(registry.rules[rule_id].severities, rule_id).toContain(severity);

    if (valid && newer) expect(severity, rule_id).toBe("INFO");
  }

  for (const rule of expected) expect(actual).toContain(rule);

  if (valid && (!newer || expected.length > 0)) expect(actual).toEqual(new Set(expected));
}

describe("ATIF v2 document validation", () => {
  let validate: Validate;

  beforeAll(() => {
    const subject: typeof Atif & { readonly validate?: Validate } = Atif;
    assert.isDefined(subject.validate, "Missing ATIF validation adapter");
    validate = subject.validate;
  });

  for (const group of ["valid", "invalid"] as const) {
    for (const { id, text, rules } of fixtures[group]) {
      const valid = group === "valid";

      const newer =
        valid && /^ATIF-v2\.[1-9]\d*$/.test(JSON.parse(text.split("\n", 1)[0]).meta.schema_version);

      const mode = id.startsWith("v2/events/") ? "v2_events" : "v2_trajectories";

      const formats: Array<Format | undefined> = id.startsWith("spec/")
        ? [undefined]
        : [undefined, mode];

      for (const format of formats) {
        it(`${id} (${format ?? "auto"})`, async () => {
          const findings = await validate(text, format);
          check(findings, valid, rules, newer);
        });
      }
    }
  }
});
