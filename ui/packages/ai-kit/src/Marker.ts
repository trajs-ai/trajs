import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const MarkerProps = Schema.Struct({
  variant: Schema.optional(Schema.Literals(["default", "separator", "border"])),
});

export type MarkerProps = typeof MarkerProps.Type;

export const Marker = Html.component({
  name: "Marker",
  props: MarkerProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b.attrs({ "data-variant": p.props.variant ?? "default" })),
  }),
});
