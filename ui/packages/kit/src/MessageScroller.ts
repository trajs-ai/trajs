import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const MessageScrollerProps = Schema.Struct({});

export type MessageScrollerProps = typeof MessageScrollerProps.Type;

export const MessageScroller = Html.component({
  name: "MessageScroller",
  props: MessageScrollerProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
