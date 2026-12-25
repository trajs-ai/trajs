import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const CodeBlockProps = Schema.Struct({});

export type CodeBlockProps = typeof CodeBlockProps.Type;

export const CodeBlock = Html.component({
  name: "CodeBlock",
  props: CodeBlockProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
