import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const AttachmentProps = Schema.Struct({
  state: Schema.optional(Schema.Literals(["idle", "uploading", "processing", "error", "done"])),
  size: Schema.optional(Schema.Literals(["default", "sm", "xs"])),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
});

export type AttachmentProps = typeof AttachmentProps.Type;

export const AttachmentMediaProps = Schema.Struct({
  variant: Schema.optional(Schema.Literals(["icon", "image"])),
});

export type AttachmentMediaProps = typeof AttachmentMediaProps.Type;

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
