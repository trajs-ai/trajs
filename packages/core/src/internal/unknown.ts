import { Schema } from "effect";

// The fallback of a kit holds the tag of an extension that kit does not declare.
// Taking a declared tag too would turn a payload that fails to read into an empty
// part.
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
