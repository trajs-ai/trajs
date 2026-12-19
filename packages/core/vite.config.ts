import { defineConfig } from "vite-plus";

// Keep Effect's star exports intact in the generated namespaces.
const aiReexports = /^#\/(Prompt|Response|Tool|Toolkit)\.ts$/;

export default defineConfig({
  pack: {
    entry: ["src/*.ts", "src/produce/*.ts", "src/transform/*.ts", "src/view/*.ts"],
    unbundle: true,
    deps: { dts: { neverBundle: aiReexports } },
    outputOptions: {
      paths: (id) => id.replace(aiReexports, "@trajs/core/$1"),
    },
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
