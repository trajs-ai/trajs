import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const BubbleProps = Schema.Struct({
  variant: Schema.optional(
    Schema.Literals(["default", "secondary", "muted", "tinted", "outline", "ghost", "destructive"]),
  ),
  align: Schema.optional(Schema.Literals(["start", "end"])),
});

export type BubbleProps = typeof BubbleProps.Type;

export const BubbleReactionsProps = Schema.Struct({
  side: Schema.optional(Schema.Literals(["top", "bottom"])),
  align: Schema.optional(Schema.Literals(["start", "end"])),
});

export type BubbleReactionsProps = typeof BubbleReactionsProps.Type;

export const Bubble = Html.component({
  name: "Bubble",
  props: BubbleProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) =>
      b.attrs({
        "data-variant": p.props.variant ?? "default",
        "data-align": p.props.align ?? "start",
      }),
    ),
  }),
});
