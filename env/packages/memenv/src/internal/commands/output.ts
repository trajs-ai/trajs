import { Effect } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";

const escapes = new Map([
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
  ["\\", "\\"],
]);

const unescapeText = (text: string) =>
  text.replace(
    /\\(x[\da-fA-F]{1,2}|0[0-7]{0,3}|[nrt\\])/g,
    (_, code: string) =>
      escapes.get(code) ??
      String.fromCharCode(
        code.startsWith("x") ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 8),
      ),
  );

export const echo = Command.make("echo", {
  run: ({ args }) => {
    let index = 0;
    let flags = "";

    while (index < args.length && /^-[neE]+$/.test(args[index])) flags += args[index++];

    const text = args.slice(index).join(" ") + (flags.includes("n") ? "" : "\n");

    return Command.write(
      flags.lastIndexOf("e") > flags.lastIndexOf("E") ? unescapeText(text) : text,
    ).pipe(Effect.as(0));
  },
});

export const pwd = Command.make("pwd", {
  run: ({ directory, args }) =>
    args.length
      ? diagnostic("pwd", "unexpected argument")
      : Command.write(directory + "\n").pipe(Effect.as(0)),
});

export const printf = Command.make("printf", {
  run: Effect.fnUntraced(function* ({ args: [format, ...args] }) {
    if (format === undefined) return yield* diagnostic("printf", "missing format");

    const template = unescapeText(format);
    let index = 0;
    let status = 0;

    do {
      const start = index;
      const errors: Array<string> = [];

      const text = template.replace(
        /%(?:%|b|(?:0(\d+))?d|(?:\.(\d+))?s|.?)/gs,
        (token, width, precision) => {
          if (token === "%%") return "%";

          const value = args[index++] ?? "";

          if (token === "%b") return unescapeText(value);

          if (token.endsWith("s")) return precision ? value.slice(0, Number(precision)) : value;

          if (token.endsWith("d")) {
            const n = Number.parseInt(value, 10) || 0;

            if (value && !/^[+-]?\d+$/.test(value)) errors.push(value + ": invalid number");

            const digits = String(Math.abs(n)).padStart(
              Math.min(Number(width), 65536) - Number(n < 0),
              "0",
            );

            return n < 0 ? "-" + digits : digits;
          }

          errors.push(token + ": invalid conversion");

          return "";
        },
      );

      for (const error of errors) status = yield* diagnostic("printf", error);

      yield* Command.write(text);

      if (index === start) break;
    } while (index < args.length);

    return status;
  }),
});
