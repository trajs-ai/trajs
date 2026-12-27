import { Button } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const ButtonGallery = Html.component({
  name: "Button",
  props: Schema.Struct({
    disabled: Schema.optional(Schema.Boolean),
    focusableWhenDisabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => Button(h, { props: h.props }).class("kit-button").children("Deploy"),
});

export const ButtonCases = Case.make(ButtonGallery, {
  default: { props: {} },
  disabled: { props: { disabled: true } },
  disabledFocusable: { props: { disabled: true, focusableWhenDisabled: true } },
});
