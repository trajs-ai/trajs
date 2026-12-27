# design-system

Everything downstream imports from here: the components of `effect/ui/kit` and `@trajs/ai-kit`, and the UnoCSS preset that styles them.

`src/index.ts` re-exports both kits, so a component is one import away: `import { Button, Bubble } from "@trajs/design-system"`.

`@trajs/design-system/Style` is the style preset: its `presets` chain carries the utility engine, its `theme` holds the tokens the component styles read, and its `shortcuts` give each component part a semantic class, such as `kit-bubble`, with the utility list that styles it. An app adds the preset to its own UnoCSS config, and puts the utilities in cascade layers so they stay below its own styles:

```ts
import { Style } from "@trajs/design-system/Style";
import { defineConfig } from "unocss";

export default defineConfig({
  presets: [Style()],
  outputToCssLayers: true,
});
```

Run `vp dev` and open `/__workbench/` to see each case. `EffectKit/all` previews the base component parts from `effect/ui/kit`, and the other cases preview `@trajs/ai-kit` components. The views put the `kit-*` semantic classes on headless parts; `gallery/setup.ts` loads `uno.css` before the cases, and `uno.config.ts` points the preset at the gallery.
