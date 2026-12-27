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
      view: (trace) =>
        trace
          .root(h.div.class("kit-trace"))
          .children(
            h.span
              .class("kit-trace-line")
              .attrs({ "data-status": "running" })
              .children("Generating response"),
            h.span
              .class("kit-trace-line")
              .attrs({ "data-status": "pending" })
              .children("Waiting for tool result"),
            h.span
              .class("kit-trace-line")
              .attrs({ "data-status": "error" })
              .children("Tool call failed"),
          ),
    }),
});

export const TraceCases = Case.make(TraceGallery, {
  empty: { props: {} },
});
