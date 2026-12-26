import { defineConfig } from "unocss";

import { Style } from "#/Style.ts";

export default defineConfig({
  presets: [Style()],
  outputToCssLayers: true,
  content: {
    pipeline: {
      include: [/gallery\/.*\.cases\.ts$/],
    },
  },
});
