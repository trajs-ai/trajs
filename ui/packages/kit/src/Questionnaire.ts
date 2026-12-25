import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const QuestionnaireProps = Schema.Struct({});

export type QuestionnaireProps = typeof QuestionnaireProps.Type;

export const Questionnaire = Html.component({
  name: "Questionnaire",
  props: QuestionnaireProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
