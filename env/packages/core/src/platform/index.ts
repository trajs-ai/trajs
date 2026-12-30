import * as Sandbox from "#/platform/Sandbox.ts";

export * as BuildImage from "#/platform/BuildImage.ts";

export { buildImage } from "#/platform/BuildImage.ts";

export * as CaptureSnapshot from "#/platform/captureSnapshot.ts";

export { captureSnapshot } from "#/platform/captureSnapshot.ts";

export * as RunSandbox from "#/platform/RunSandbox.ts";

export { runSandbox } from "#/platform/RunSandbox.ts";

type Sandbox<R = never> = Sandbox.Sandbox<R>;

export { Sandbox };
