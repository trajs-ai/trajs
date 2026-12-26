import { definePreset, presetWind4 } from "unocss";

export const Style = definePreset(() => ({
  name: "@trajs/design-system",
  presets: [presetWind4()],
  // Theme tokens the component styles read, such as `--colors-*`.
  theme: {},
  // One semantic class per component part, such as `kit-bubble`, mapped to the
  // utility list that styles it.
  shortcuts: {},
}));
