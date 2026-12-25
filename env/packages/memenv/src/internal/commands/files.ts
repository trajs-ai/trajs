import { basename as base, dirname as parent } from "node:path/posix";

import { Effect } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";

const component = (name: "basename" | "dirname") =>
  Command.make(name, {
    run: ({ args }) => {
      const { flags, operands } = options(args);
      const [path, suffix] = operands;

      if (flags || path === undefined || operands.length > (name === "basename" ? 2 : 1))
        return diagnostic(name, "expected a path");

      const file = base(path) || (path ? "/" : "");

      const result =
        name === "dirname"
          ? parent(path).replace(/\/+$/, "") || "/"
          : suffix && suffix !== file && file.endsWith(suffix)
            ? file.slice(0, -suffix.length)
            : file;

      return Command.write(result + "\n").pipe(Effect.as(0));
    },
  });

export const basename = component("basename");
export const dirname = component("dirname");
