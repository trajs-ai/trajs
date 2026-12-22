import * as Tool from "#/Tool.ts";
import type * as ToolExtension from "#/ToolExtension.ts";

/**
 * Minimal `Tool` for building Response Parts from a `ToolExtension`.
 *
 * @internal
 */
export type ResponseTool<Ext extends ToolExtension.Any> = Tool.Tool<
  Ext["tag"],
  {
    readonly parameters: Ext["parameters"];
    readonly success: Ext["success"];
    readonly failure: Ext["failure"];
    readonly failureMode: Ext["failureMode"];
  },
  never,
  "client"
> & { readonly requiresHandler: false };

export type ResponseTools<ToolExts extends Record<string, ToolExtension.Any>> = {
  readonly [Name in keyof ToolExts]: ResponseTool<ToolExts[Name]>;
};

/**
 * Minimal `Tool` for building Response Parts from a `ToolExtension`.
 *
 * @internal
 */
export const toResponseTool = <Ext extends ToolExtension.Any>(ext: Ext): ResponseTool<Ext> =>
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
