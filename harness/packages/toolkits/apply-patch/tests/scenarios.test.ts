import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vite-plus/test";

import { applyPatch, snapshotDirectory, withTempDir } from "./support.ts";

const scenariosDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/scenarios");

const scenarioNames = (await readdir(scenariosDir, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

// The upstream scenarios drive the standalone CLI, which applies hunks one by
// one, so a later failure leaves earlier writes behind. The tool handler verifies
// every hunk before writing anything (codex's `verify_apply_patch_args`), so a
// failing patch leaves the directory untouched.
const verifiedBeforeWriting = new Set(["015_failure_after_partial_success_leaves_changes"]);

const snapshotIfPresent = async (dir: string): Promise<Map<string, string>> => {
  const present = await access(dir).then(
    () => true,
    () => false,
  );

  return present ? snapshotDirectory(dir) : new Map();
};

const seedInput = async (inputDir: string, cwd: string): Promise<void> => {
  for (const [path, contents] of await snapshotIfPresent(inputDir)) {
    const target = join(cwd, path);

    if (contents === "<dir>") {
      await mkdir(target, { recursive: true });
    } else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await readFile(join(inputDir, path)));
    }
  }
};

describe("apply_patch scenarios", () => {
  for (const name of scenarioNames) {
    test(name, async () => {
      const dir = join(scenariosDir, name);

      await withTempDir(async (cwd) => {
        const inputDir = join(dir, "input");

        await seedInput(inputDir, cwd);
        await applyPatch(cwd, await readFile(join(dir, "patch.txt"), "utf8"));

        const expectedDir = verifiedBeforeWriting.has(name) ? inputDir : join(dir, "expected");

        expect(await snapshotDirectory(cwd)).toEqual(await snapshotIfPresent(expectedDir));
      });
    });
  }
});
