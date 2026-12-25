import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const TraceProps = Schema.Struct({});

export type TraceProps = typeof TraceProps.Type;

export const Trace = Html.component({
  name: "Trace",
  props: TraceProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
