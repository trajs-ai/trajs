import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const MessageProps = Schema.Struct({});

export type MessageProps = typeof MessageProps.Type;

export const Message = Html.component({
  name: "Message",
  props: MessageProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
