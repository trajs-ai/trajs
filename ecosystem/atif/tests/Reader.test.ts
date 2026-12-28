import { assert, beforeAll, describe, expect, it } from "vite-plus/test";

import * as Atif from "#/index.ts";

import schema from "./fixtures/atif-record.schema.json" with { type: "json" };
import fixtures from "./fixtures/reader.json" with { type: "json" };
import registry from "./fixtures/rules.json" with { type: "json" };

interface ReadResult {
  readonly output: string;
  readonly findings: ReadonlyArray<{
    readonly rule_id: keyof typeof registry.rules;
    readonly severity: "INFO" | "WARNING" | "ERROR";
  }>;
}

type Read = (text: string) => ReadResult | Promise<ReadResult>;

function records(text: string) {
  return text.split(/\r?\n/).flatMap((line) => (line.trim() ? [JSON.parse(line)] : []));
}

it("covers the five official reader cases with registered recovery rules", () => {
  const rules = Object.entries(registry.rules).flatMap(([id, rule]) =>
    rule.category === "reader" ? [id] : [],
  );

  expect(fixtures).toHaveLength(5);

  for (const fixture of fixtures) {
    for (const rule of fixture.rules) expect(rules, fixture.id).toContain(rule);
  }
});

describe("ATIF v2 lenient reader", () => {
  let read: Read;

  beforeAll(() => {
    const subject: typeof Atif & { readonly read?: Read } = Atif;
    assert.isDefined(subject.read, "Missing ATIF reader adapter");
    read = subject.read;
  });

  for (const { id, input, expected, rules, allow_unknown_meta_fields } of fixtures) {
    it(id, async () => {
      const { output, findings } = await read(input);
      expect(findings.map((finding) => finding.rule_id)).toStrictEqual(rules);

      for (const { rule_id, severity } of findings) {
        expect(registry.rules[rule_id].severities, rule_id).toContain(severity);
      }

      const actual = records(output);
      const golden = records(expected);
      expect(actual).toHaveLength(golden.length);

      const extra = Object.keys(actual[0].meta).some(
        (key) => !Object.hasOwn(schema.$defs.DocumentMeta.properties, key),
      );

      expect(extra).toBe(allow_unknown_meta_fields);

      for (const [index, record] of golden.entries()) {
        expect(actual[index], `line ${index + 1}`).toStrictEqual(record);
      }
    });
  }
});
