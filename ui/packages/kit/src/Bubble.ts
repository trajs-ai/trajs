import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const BubbleProps = Schema.Struct({});

export type BubbleProps = typeof BubbleProps.Type;

export const Bubble = Html.component({
  name: "Bubble",
  props: BubbleProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
