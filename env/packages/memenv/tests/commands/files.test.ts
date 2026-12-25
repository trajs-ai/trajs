import { ProcessEnv } from "@trajs/env";
import { test } from "vite-plus/test";

import { cli } from "../cli.ts";
import { expectResult } from "../sandbox.ts";

cli((run) => {
  const paths = [
    { path: "file", basename: "file", dirname: "." },
    { path: "/a/", basename: "a", dirname: "/" },
    { path: "///", basename: "/", dirname: "/" },
    { path: "src//a b/report.txt///", basename: "report.txt", dirname: "src//a b" },
    { path: "src/../out", basename: "out", dirname: "src/.." },
    { path: "", basename: "", dirname: "." },
  ];

  for (const program of ["basename", "dirname"] as const) {
    test.each(paths)(program + " handles '$path' without resolving it", async (example) => {
      const result = await run(ProcessEnv.run({ program, args: [example.path] }));

      expectResult(result, example[program] + "\n");
    });
  }

  test.each([
    { args: ["a/b.txt///", ".txt"], stdout: "b\n" },
    { args: ["a.x.x", ".x"], stdout: "a.x\n" },
    { args: ["x/.env", ".env"], stdout: ".env\n" },
    { args: ["--", "-name.txt", ".txt"], stdout: "-name\n" },
  ])(
    "basename strips at most one suffix and keeps a nonempty name for $args",
    async ({ args, stdout }) => {
      expectResult(await run(ProcessEnv.run({ program: "basename", args })), stdout);
    },
  );
});
