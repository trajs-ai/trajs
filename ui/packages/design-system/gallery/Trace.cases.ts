import { Trace, TraceProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const TraceGallery = Html.component({
  name: "Trace",
  props: TraceProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Trace(h, {
      props: h.props,
      view: (trace) => trace.root(h.div.class("kit-trace")).children("Trace"),
    }),
});

export const TraceCases = Case.make(TraceGallery, {
  empty: { props: {} },
});
