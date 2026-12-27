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
  view: (h) => {
    const variant = h.props.variant ?? "default";
    const size = h.props.size ?? "default";

    const code =
      variant === "destructive" ? 'throw new Error("Deploy failed")' : "const answer = 42";

    return CodeBlock(h, {
      props: h.props,
      view: (codeBlock) => {
        const root = codeBlock
          .root(h.div)
          .class(
            "kit-code-block",
            variant === "destructive" && "kit-code-block-destructive",
            size === "sm" && "kit-code-block-sm",
          );

        const lines = [
          h.span.class("kit-code-block-line kit-code-block-line-highlighted").children(code),
          h.span.class("kit-code-block-line kit-code-block-line-added").children("+ return answer"),
          h.span.class("kit-code-block-line kit-code-block-line-removed").children("- return 41"),
        ];

        const source = h.code.children(...lines);

        const content = h.pre
          .class("kit-code-block-content")
          .attr("tabindex", "0")
          .children(source);

        return root.children(content);
      },
    });
  },
});

export const CodeBlockCases = Case.make(CodeBlockGallery, {
  default: { props: {} },
  destructive: { props: { variant: "destructive", size: "sm" } },
});
