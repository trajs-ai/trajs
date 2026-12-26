import { Marker, MarkerProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const MarkerGallery = Html.component({
  name: "Marker",
  props: MarkerProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Marker(h, {
      props: h.props,
      view: (marker) => marker.root(h.div.class("kit-marker")).children("Marker"),
    }),
});

export const MarkerCases = Case.make(MarkerGallery, {
  default: { props: {} },
  separator: { props: { variant: "separator" } },
  border: { props: { variant: "border" } },
});
