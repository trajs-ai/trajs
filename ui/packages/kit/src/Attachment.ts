import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const AttachmentProps = Schema.Struct({});

export type AttachmentProps = typeof AttachmentProps.Type;

export const Attachment = Html.component({
  name: "Attachment",
  props: AttachmentProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
