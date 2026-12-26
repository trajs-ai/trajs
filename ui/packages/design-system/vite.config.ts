import { DevToolsVite } from "@effect/ui-devtools/node";
import UnoCSS from "unocss/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    UnoCSS(),
    DevToolsVite.plugin({
      workbench: {
        cases: "/gallery/**/*.cases.ts",
        setup: "/gallery/setup.ts",
      },
    }),
  ],
  pack: {
    entry: ["src/index.ts", "src/Style.ts"],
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
