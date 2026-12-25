import { DevToolsVite } from "@effect/ui-devtools/node";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [DevToolsVite.plugin({ workbench: { cases: "/gallery/**/*.cases.ts" } })],
  pack: {
    unbundle: true,
    dts: {
      generator: "tsgo",
    },
    exports: {
      devExports: true,
      customExports: (exports, { isPublish }) => ({
        ...exports,
        "./*": isPublish ? "./dist/*.mjs" : "./src/*.ts",
        "./internal/*": null,
        "./*/index": null,
      }),
    },
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {},
});
