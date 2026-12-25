import { Schema } from "effect";
import { Html } from "effect/ui/html";

const QuestionnaireChoice = Schema.Struct({
  value: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
});

export const QuestionnaireItemStatus = Schema.Literals(["unanswered", "answered", "skipped"]);

export type QuestionnaireItemStatus = typeof QuestionnaireItemStatus.Type;

export const QuestionnaireItemDefinition = Schema.Struct({
  name: Schema.String,
  required: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  choices: Schema.optional(Schema.Array(QuestionnaireChoice)),
});

export type QuestionnaireItemDefinition = typeof QuestionnaireItemDefinition.Type;

export const QuestionnaireProps = Schema.Struct({
  item: Schema.optional(Schema.String),
  defaultItem: Schema.optional(Schema.String),
  items: Schema.optional(Schema.Array(QuestionnaireItemDefinition)),
  shortcuts: Schema.optional(Schema.Literals(["letters", "numbers"])),
});

export type QuestionnaireProps = typeof QuestionnaireProps.Type;

export const QuestionnaireRootState = Schema.Struct({
  current: Schema.Finite,
  first: Schema.Boolean,
  last: Schema.Boolean,
  total: Schema.Finite,
});

export type QuestionnaireRootState = typeof QuestionnaireRootState.Type;

const QuestionnaireModel = Schema.Struct({
  ...QuestionnaireRootState.fields,
});

export const QuestionnaireItemProps = Schema.Struct({
  name: Schema.String,
  required: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  multiple: Schema.optional(Schema.Boolean),
  invalid: Schema.optional(Schema.Boolean),
});

export type QuestionnaireItemProps = typeof QuestionnaireItemProps.Type;

export const QuestionnaireChoiceProps = Schema.Struct({
  value: Schema.String,
  checked: Schema.optional(Schema.Boolean),
  defaultChecked: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
});

export type QuestionnaireChoiceProps = typeof QuestionnaireChoiceProps.Type;

export const QuestionnaireInputProps = Schema.Struct({
  type: Schema.optional(
    Schema.Literals([
      "date",
      "datetime-local",
      "email",
      "month",
      "number",
      "password",
      "search",
      "tel",
      "text",
      "time",
      "url",
      "week",
    ]),
  ),
});

export type QuestionnaireInputProps = typeof QuestionnaireInputProps.Type;

export const QuestionnaireItemState = Schema.Struct({
  active: Schema.Boolean,
  disabled: Schema.Boolean,
  invalid: Schema.Boolean,
  multiple: Schema.Boolean,
  required: Schema.Boolean,
  status: QuestionnaireItemStatus,
});

export type QuestionnaireItemState = typeof QuestionnaireItemState.Type;

export const QuestionnaireChoiceState = Schema.Struct({
  checked: Schema.Boolean,
  disabled: Schema.Boolean,
  invalid: Schema.Boolean,
  shortcut: Schema.NullOr(Schema.String),
  type: Schema.Literals(["checkbox", "radio"]),
});

export type QuestionnaireChoiceState = typeof QuestionnaireChoiceState.Type;

export const QuestionnaireInputState = Schema.Struct({
  disabled: Schema.Boolean,
  filled: Schema.Boolean,
  invalid: Schema.Boolean,
});

export type QuestionnaireInputState = typeof QuestionnaireInputState.Type;

export const QuestionnaireNavigationState = Schema.Struct({
  disabled: Schema.Boolean,
  shortcut: Schema.NullOr(Schema.Literal("Enter")),
  status: Schema.NullOr(QuestionnaireItemStatus),
  visible: Schema.Boolean,
});

export type QuestionnaireNavigationState = typeof QuestionnaireNavigationState.Type;

export const Questionnaire = Html.component({
  name: "Questionnaire",
  props: QuestionnaireProps,
  model: QuestionnaireModel,
  message: Schema.Never,
}).make({
  init: () => ({ current: 1, first: true, last: true, total: 1 }),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
