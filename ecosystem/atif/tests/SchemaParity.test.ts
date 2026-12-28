import { fullFormats } from "ajv-formats/dist/formats.js";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Result, Schema, SchemaAST, SchemaIssue } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { CanonicalAction, Common, Record } from "#/index.ts";

import record from "./fixtures/atif-record.schema.json" with { type: "json" };
import canonical from "./fixtures/canonical-actions.schema.json" with { type: "json" };
import common from "./fixtures/common-defs.schema.json" with { type: "json" };
import fixtures from "./fixtures/records.json" with { type: "json" };

const ajv = new Ajv2020({
  strict: true,
  strictRequired: false,
  allErrors: true,
  formats: fullFormats,
});

ajv.addSchema([common, canonical]);

const validate = ajv.compile(record);

const models: Readonly<Record<string, Schema.Top>> = {
  ...Common,
  ...CanonicalAction,
  ...Record,
  ContentPartBase: Common.ContentPartEvent,
  OutputContentPartBase: Common.OutputContentPartEvent,
  AgentMetadataProperties: Common.AgentMetadataPatch,
  SandboxMetadata: Common.SandboxConfig,
  VcsMetadata: Common.VcsInfo,
  TrajectoryProperties: Record.Trajectory,
  CanonicalActionStrict: CanonicalAction.CanonicalAction,
  CanonicalActionPartial: CanonicalAction.CanonicalActionEvent,
  CanonicalMultiActionStrict: CanonicalAction.CanonicalMultiAction,
  CanonicalMultiActionPartial: CanonicalAction.CanonicalMultiAction,
};

const nonStruct = new Set([
  "JsonObject",
  "Extensions",
  "ModifiedFieldsMap",
  "CanonicalVariantUnion",
]);

interface Definition {
  readonly type?: string;
  readonly $ref?: string;
  readonly properties?: object;
  readonly allOf?: ReadonlyArray<Definition>;
}

function properties(defs: Record<string, Definition>, current: Definition): string[] {
  const names = Object.keys(current.properties ?? {});

  if (current.$ref?.startsWith("#/$defs/")) {
    names.push(...properties(defs, defs[current.$ref.slice(8)]));
  }

  for (const child of current.allOf ?? []) names.push(...properties(defs, child));

  return names;
}

function fields(ast: SchemaAST.AST): PropertyKey[] {
  if (SchemaAST.isUnion(ast)) return ast.types.flatMap(fields);

  if (SchemaAST.isSuspend(ast)) return fields(ast.thunk());

  if (SchemaAST.isObjects(ast)) return ast.propertySignatures.map((field) => field.name);

  throw new Error(`Expected object schema, got ${ast._tag}`);
}

function keys(model: Schema.Top) {
  return [...new Set(fields(SchemaAST.toEncoded(model.ast)))];
}

const schemas = [common, canonical, record];

it("covers the official v2.0 definitions and fixtures", () => {
  const names = new Set<string>();

  for (const schema of schemas) {
    for (const definition of Object.values(schema.$defs)) {
      for (const name of properties(schema.$defs, definition)) names.add(name);
    }
  }

  expect(names.size).toBeGreaterThanOrEqual(150);
  expect(fixtures.valid.length).toBeGreaterThanOrEqual(14);
});

describe("ATIF v2.0 structured fields", () => {
  it("preserves field order across paired models", () => {
    expect
      .soft(keys(Common.ContentPart))
      .toEqual([
        "type",
        "text",
        "reasoning",
        "data",
        "source",
        "action_id",
        "modified_fields",
        "extensions",
      ]);
    expect.soft(keys(Common.ContentPartEvent)).toEqual(keys(Common.ContentPart));
    expect.soft(keys(Common.AgentMetadata)[0]).toBe("name");
    expect.soft(keys(Common.AgentMetadataPatch)).toEqual(keys(Common.AgentMetadata));
    expect.soft(keys(Record.Action)[0]).toBe("action_id");
    expect.soft(keys(Record.Action)[10]).toBe("name");
    expect.soft(keys(Record.ActionEvent)).toEqual(keys(Record.Action));
    expect.soft(keys(Record.Step)[0]).toBe("step_id");
    expect.soft(keys(Record.Step)[4]).toBe("source");
    expect.soft(keys(Record.StepEvent)).toEqual(keys(Record.Step));
    expect.soft(keys(Record.Trajectory)[0]).toBe("parent_trajectory_id");
    expect.soft(keys(Record.Trajectory)[16]).toBe("agent");
    expect.soft(keys(Record.ManifestTrajectory)).toEqual(keys(Record.Trajectory));
    expect.soft(keys(Record.TrajectoryPatch)[0]).toBe("parent_trajectory_id");
    expect.soft(keys(Record.TrajectoryPatch)[10]).toBe("agent");
  });

  for (const schema of schemas) {
    const defs: Record<string, Definition> = schema.$defs;
    const file = schema.$id.split("/").at(-1);

    it(`matches every object definition in ${file}`, () => {
      const differences: string[] = [];

      for (const [name, body] of Object.entries(defs)) {
        if (nonStruct.has(name)) continue;
        const target = body.$ref?.startsWith("#/$defs/") ? defs[body.$ref.slice(8)] : body;

        if (target.type !== "object") continue;

        const model = models[name.replace(/Props$/, "")];
        expect(model, name).toBeDefined();
        const expected = new Set(properties(defs, body));
        const actual = new Set(keys(model));
        const missing = [...expected].filter((key) => !actual.has(key));
        const extra = [...actual].filter((key) => !expected.has(String(key)));

        if (missing.length) differences.push(`${name} missing ${missing.join(", ")}`);

        if (extra.length) differences.push(`${name} extra ${extra.join(", ")}`);
      }

      expect(differences).toStrictEqual([]);
    });
  }
});

// Recursive Schema.Top fields erase the service types of the otherwise synchronous codec.
const codec = Schema.make<
  Schema.Codec<typeof Record.AtifRecord.Type, typeof Record.AtifRecord.Encoded>
>(Record.AtifRecord.ast);

const decode = Schema.decodeUnknownResult(codec);
const encode = Schema.encodeSync(codec);
const format = SchemaIssue.makeFormatterStandardSchemaV1();

describe("ATIF v2.0 record round-trip", () => {
  for (const { id, text } of fixtures.valid) {
    const lines = text.split(/\r?\n/).filter((line) => line.trim());

    // The SDK tests newer minor versions separately from the pinned v2.0 schema.
    if (/^ATIF-v2\.[1-9]\d*$/.test(JSON.parse(lines[0]).meta.schema_version)) continue;

    it(id, () => {
      const errors: string[] = [];

      for (const [index, line] of lines.entries()) {
        const label = `line ${index + 1}`;
        const result = decode(JSON.parse(line));

        if (Result.isFailure(result)) {
          errors.push(`${label}: ${result.failure.message}`);
          continue;
        }

        const emitted = JSON.parse(JSON.stringify(encode(result.success)));
        const valid = validate(emitted);
        expect.soft(valid, `${label}: ${ajv.errorsText(validate.errors)}`).toBe(true);
        expect.soft(emitted, label).toStrictEqual(JSON.parse(line));
      }

      expect(errors).toStrictEqual([]);
    });
  }
});

describe("ATIF v2.0 invalid records", () => {
  for (const { id, rules, text } of fixtures.invalid) {
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      // Framing and cross-record violations belong to the document validator.
      if (!line.trim()) continue;
      let input: unknown;

      try {
        input = JSON.parse(line);
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }

      if (validate(input)) continue;

      it(`${id} line ${index + 1} (${rules.join(", ")})`, () => {
        const result = decode(input);

        if (Result.isSuccess(result)) throw new Error("Accepted an invalid record");

        for (const issue of format(result.failure.issue).issues) {
          expect(issue.path ?? [], issue.message).not.toContain("_version");
        }
      });
    }
  }
});
