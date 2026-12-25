import { Schema } from "effect";
import { Prompt } from "effect/ai";
import { Html } from "effect/ui/html";

export const MessageProps = Schema.Struct({
  message: Prompt.Message,
});

export type MessageProps = typeof MessageProps.Type;

export const Message = Html.component({
  name: "Message",
  props: MessageProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const align = p.props.message.role === "user" ? "end" : "start";

    return {
      align,
      root: p.part("div", (b) => b.attrs({ "data-align": align })),
    };
  },
});
