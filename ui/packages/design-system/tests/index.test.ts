import { expect, test } from "vite-plus/test";

import { Bubble, Button } from "#/index.ts";
import { Style } from "#/Style.ts";

test("exports both kits' components", () => {
  expect(Bubble).toBeDefined();
  expect(Button).toBeDefined();
});

test("exports its style preset", () => {
  expect(Style().name).toBe("@trajs/design-system");
});
