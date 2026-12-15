import { Schema } from "effect";

export const undeclared = <
  Fallback extends Schema.Top & { readonly Type: { readonly _tag: string } },
>(
  fallback: Fallback,
  tags: ReadonlyArray<string>,
  what: string,
) =>
  fallback.check(
    Schema.makeFilter((value: Fallback["Type"]) =>
      tags.includes(value._tag) ? `${what} '${value._tag}' is declared by this kit` : undefined,
    ),
  );
