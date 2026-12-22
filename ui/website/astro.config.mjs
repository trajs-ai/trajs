// @ts-check
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { remarkOndine } from "ondine/remark";

/** @type {import('@astrojs/markdown-remark').RemarkPlugin} */
const ondineRemarkPlugin = /** @type {import('@astrojs/markdown-remark').RemarkPlugin} */ (
  /** @type {any} */ (remarkOndine)
);

// https://astro.build/config
export default defineConfig({
  markdown: {
    processor: unified({
      remarkPlugins: [ondineRemarkPlugin],
    }),
  },
  integrations: [
    starlight({
      title: "My Docs",
      customCss: ["./src/styles/ondine.css"],
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/withastro/starlight" }],
      sidebar: [
        {
          label: "Guides",
          items: [
            // Each item here is one entry in the navigation menu.
            { label: "Example Guide", slug: "guides/example" },
          ],
        },
        {
          label: "Reference",
          items: [{ autogenerate: { directory: "reference" } }],
        },
        {
          label: "Build from Scratch",
          items: [{ autogenerate: { directory: "build-from-scratch" } }],
        },
      ],
    }),
  ],
});
