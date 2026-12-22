import * as Tool from "#/Tool.ts";
import type * as ToolExtension from "#/ToolExtension.ts";

/**
 * Minimal `Tool` for building Response Parts from a `ToolExtension`.
 *
 * @internal
 */
export const toResponseTool = <Ext extends ToolExtension.Any>(ext: Ext) =>
  Object.assign(
    Tool.make(ext.tag, {
      description: ext.description,
      failureMode: ext.failureMode,
      execution: "client",
      parameters: ext.parameters,
      success: ext.success,
      failure: ext.failure,
    }),
    { requiresHandler: false as const },
  );
