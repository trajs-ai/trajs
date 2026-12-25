import { Schema } from "effect";
import { Prompt } from "effect/ai";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

import { Message, MessageProps } from "#/Message.ts";

const MessageGallery = Html.component({
  name: "Message",
  props: MessageProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Message(h, {
      props: h.props,
      view: (message) =>
        message.root(h.div).children(message.align === "end" ? "user" : "assistant"),
    }),
});

const text = (role: "user" | "assistant", content: string) =>
  Prompt.makeMessage(role, {
    content: [Prompt.textPart({ text: content })],
  });

export const MessageCases = Case.make(MessageGallery, {
  user: { props: { message: text("user", "Hello") } },
  assistant: { props: { message: text("assistant", "Hi there") } },
});
