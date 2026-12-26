import { Bubble, BubbleProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const BubbleGallery = Html.component({
  name: "Bubble",
  props: BubbleProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Bubble(h, {
      props: h.props,
      view: (bubble) => bubble.root(h.div.class("kit-bubble")).children("Hello from the kit"),
    }),
});

export const BubbleCases = Case.make(BubbleGallery, {
  default: { props: {} },
  end: { props: { variant: "tinted", align: "end" } },
});
