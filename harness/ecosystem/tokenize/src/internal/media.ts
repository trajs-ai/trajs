import type { Prompt } from "@trajs/core";

import { imageSize, type ImageSize } from "#/internal/image.ts";
import type { Options } from "#/Tokenize.ts";

const fitOpenAi = (size: ImageSize): ImageSize => {
  const max = 2048;
  const longest = Math.max(size.width, size.height);

  if (longest <= max) return size;

  const scale = max / longest;

  return {
    width: Math.max(1, Math.floor(size.width * scale)),
    height: Math.max(1, Math.floor(size.height * scale)),
  };
};

const patchCount = (size: ImageSize, edge: number): number =>
  Math.ceil(size.width / edge) * Math.ceil(size.height / edge);

const openAiTokens = (size: ImageSize): number => {
  const fitted = fitOpenAi(size);
  const scale = Math.min(1, 768 / Math.min(fitted.width, fitted.height));
  const width = Math.floor(fitted.width * scale);
  const height = Math.floor(fitted.height * scale);

  return 85 + 170 * patchCount({ width, height }, 512);
};

const openAiPatchTokens = (size: ImageSize): number => {
  const fitted = fitOpenAi(size);
  const edge = 32;
  const budget = 2500;
  const multiplier = 1.2;
  const patches = patchCount(fitted, edge);

  if (patches <= budget) return Math.ceil(patches * multiplier);

  const shrink = Math.sqrt((edge * edge * budget) / (fitted.width * fitted.height));

  const whole = (side: number): number => {
    const count = (side * shrink) / edge;

    return Math.floor(count) / count;
  };

  const adjusted = shrink * Math.min(whole(fitted.width), whole(fitted.height));
  const width = Math.floor(fitted.width * adjusted);
  const height = Math.floor(fitted.height * adjusted);

  return Math.ceil(patchCount({ width, height }, edge) * multiplier);
};

const roundTiesToEven = (value: number): number => {
  const floor = Math.floor(value);

  if (value - floor !== 0.5) return Math.round(value);

  return floor % 2 === 0 ? floor : floor + 1;
};

const anthropicTokens = (size: ImageSize): number => {
  const maxEdge = 1568;
  const maxTokens = 1568;
  const longest = Math.max(size.width, size.height);
  const aspect = longest / Math.min(size.width, size.height);

  const patches = (width: number) =>
    patchCount({ width, height: Math.max(roundTiesToEven(width / aspect), 1) }, 28);

  let inside = 1;
  let outside = Math.min(longest, maxEdge) + 1;

  while (inside + 1 < outside) {
    const middle = Math.floor((inside + outside) / 2);

    if (patches(middle) <= maxTokens) inside = middle;
    else outside = middle;
  }

  return patches(inside);
};

const rules = {
  openai: openAiTokens,
  "openai-patch": openAiPatchTokens,
  anthropic: anthropicTokens,
};

export const mediaTokens = (part: Prompt.FilePart, media?: Options["media"]): number => {
  if (!part.mediaType.startsWith("image/")) return 100;

  if (media === undefined) return 85;

  const size = imageSize(part.data);

  return size === undefined ? 85 : rules[media](size);
};
