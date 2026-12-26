import { CodeBlock, CodeBlockProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const CodeBlockGallery = Html.component({
  name: "CodeBlock",
  props: CodeBlockProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    CodeBlock(h, {
      props: h.props,
      view: (codeBlock) =>
        codeBlock.root(h.div.class("kit-code-block")).children("const answer = 42"),
    }),
});

export const CodeBlockCases = Case.make(CodeBlockGallery, {
  default: { props: {} },
  destructive: { props: { variant: "destructive", size: "sm" } },
});
