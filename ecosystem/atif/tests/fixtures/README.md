# ATIF v2 conformance fixtures

The schemas, validation cases, reader pairs and rule registry come from
[harbor-framework/atif](https://github.com/harbor-framework/atif) under the
[Apache License 2.0](./LICENSE). JSON files are formatted locally. NDJSON
strings preserve the original input, including malformed lines, large integer
literals and the unterminated tail in the reader suite.

Run the suites independently from `ecosystem/atif`.

```sh
vp test tests/SchemaParity.test.ts
vp test tests/Validation.test.ts
vp test tests/Reader.test.ts
```

- **Schema parity** follows `sdks/python/tests/v2/test_schema_parity.py`.
  It compares structured fields and checks exact JSON round-trips of v2.0
  validation fixtures and examples against the Draft 2020-12 record schema.
  Negative tests cover individual JSON values rejected by that schema.
- **Validation** follows `sdks/python/tests/test_conformance.py`. It passes
  each raw document twice, with automatic detection and with the suite's
  explicit format. Examples use automatic detection. Invalid cases require
  an error and at least the listed rule IDs. Valid cases check warnings and
  newer minor versions allow only informational findings.
- **Reader** follows `sdks/python/tests/v2/test_conformance_reader.py`.
  It checks ordered recovery diagnostics, unknown header fields and the
  re-emitted JSON records in order, including key presence and timestamp strings.

The two document suites bind their test adapters in `beforeAll`. Missing
implementations fail suite setup. The fixture checks run independently.
The test adapters accept raw text and must return the implementation's own
findings. The reader adapter also returns the re-emitted NDJSON.

To refresh from a local ATIF checkout, install its validator dependencies with
`npm ci` in its `scripts` directory, then run
`vp node tests/fixtures/sync.mjs /path/to/atif` from `ecosystem/atif`.
The default source is `references/atif` at the workspace root.
The script runs the upstream validator before copying any data.
