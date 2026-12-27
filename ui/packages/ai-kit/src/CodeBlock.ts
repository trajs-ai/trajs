import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const CodeBlockProps = Schema.Struct({
  variant: Schema.optional(Schema.Literals(["default", "destructive"])),
  size: Schema.optional(Schema.Literals(["default", "sm"])),
});

export type CodeBlockProps = typeof CodeBlockProps.Type;

export const CodeBlockContentProps = Schema.Struct({
  wrap: Schema.optional(Schema.Boolean),
  lineNumbers: Schema.optional(Schema.Boolean),
  startLine: Schema.optional(Schema.Finite),
});

export type CodeBlockContentProps = typeof CodeBlockContentProps.Type;

export const CodeBlockLineProps = Schema.Struct({
  variant: Schema.optional(Schema.Literals(["default", "added", "removed", "highlighted"])),
});

export type CodeBlockLineProps = typeof CodeBlockLineProps.Type;

export const CodeBlockCopyButtonProps = Schema.Struct({
  value: Schema.String,
});

export type CodeBlockCopyButtonProps = typeof CodeBlockCopyButtonProps.Type;

export const CodeBlock = Html.component({
  name: "CodeBlock",
  props: CodeBlockProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) =>
      b.attrs({
        "data-variant": p.props.variant ?? "default",
        "data-size": p.props.size ?? "default",
      }),
    ),
  }),
});
