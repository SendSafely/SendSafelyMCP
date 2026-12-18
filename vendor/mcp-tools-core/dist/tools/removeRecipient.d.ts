import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ToolContext, ToolExtra } from "../context.js";
export interface RemoveRecipientArgs {
    package_id: string;
    recipient_id: string;
    proceed_without_prompt?: boolean | undefined;
}
export declare function handleRemoveRecipient(args: RemoveRecipientArgs, extra: ToolExtra, ctx: ToolContext): Promise<CallToolResult>;
export declare function registerRemoveRecipient(mcp: McpServer, ctx: ToolContext): void;
