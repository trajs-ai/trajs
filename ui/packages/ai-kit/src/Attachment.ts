import { Schema } from "effect";
import { Prompt } from "effect/ai";
import { Html } from "effect/ui/html";

export const AttachmentProps = Schema.Struct({
  // Absent until the upload produces a file part.
  part: Schema.optional(Prompt.FilePart),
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
  parts: (p) => {
    const { part } = p.props;

    return {
      fileName: part?.fileName,
      mediaType: part?.mediaType,
      root: p.part("div", (b) =>
        b.attrs({
          "data-state": p.props.state ?? "done",
          "data-size": p.props.size ?? "default",
          "data-orientation": p.props.orientation ?? "horizontal",
        }),
      ),
    };
  },
});
