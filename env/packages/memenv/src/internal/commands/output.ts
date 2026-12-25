import { Effect } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";

export const echo = Command.make("echo", {
  run: ({ args }) => {
    const text = args[0] === "-n" ? args.slice(1).join(" ") : args.join(" ") + "\n";

    return Command.write(text).pipe(Effect.as(0));
  },
});

export const pwd = Command.make("pwd", {
  run: ({ directory }) => Command.write(directory + "\n").pipe(Effect.as(0)),
});

const escapes = new Map([
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
  ["\\", "\\"],
  ["0", "\0"],
]);

const unescapeText = (text: string) =>
  text.replace(/\\([nrt\\0])/g, (match, code: string) => escapes.get(code) ?? match);

export const printf = Command.make("printf", {
  run: ({ args: [format, ...args] }) => {
    if (format === undefined) return diagnostic("printf", "missing format", 2);

    const template = unescapeText(format);
    let index = 0;
    let text = "";

    do {
      const start = index;

      text += template.replace(/%[%sdb]/g, (token) => {
        if (token === "%%") return "%";

        const value = args[index++] ?? "";

        if (token === "%b") return unescapeText(value);

        if (token !== "%d") return value;

        const integer = Math.trunc(Number(value));

        return String(integer);
      });

      if (index === start) break;
    } while (index < args.length);

    return Command.write(text).pipe(Effect.as(0));
  },
});
