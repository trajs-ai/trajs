import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

import { MessageScroller, MessageScrollerProps } from "#/MessageScroller.ts";

const MessageScrollerGallery = Html.component({
  name: "MessageScroller",
  props: MessageScrollerProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    MessageScroller(h, {
      props: h.props,
      view: (scroller) => scroller.root(h.div).children("Messages"),
    }),
});

export const MessageScrollerCases = Case.make(MessageScrollerGallery, {
  default: { props: {} },
  lastAnchor: {
    props: { defaultScrollPosition: "last-anchor", autoScroll: true },
  },
});
