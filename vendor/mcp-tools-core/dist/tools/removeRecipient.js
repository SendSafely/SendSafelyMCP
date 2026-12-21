import { approvalGateError, CONSENT_FALLBACK_INSTRUCTIONS, proceedWithoutPromptSchema, } from "../approval.js";
import { packageIdSchema, recordIdSchema } from "../idSchemas.js";
import { jsonResult } from "../jsonResult.js";
import { runTool } from "../runTool.js";
import { safeHandler } from "../safeHandler.js";
import { removeRecipient } from "../sdk/sdkPromise.js";
export async function handleRemoveRecipient(args, extra, ctx) {
    return runTool("remove_recipient", "Failed to remove recipient", async () => {
        const client = await ctx.getClient(extra);
        const approval = await ctx.requireUserApproval(`Remove recipient ${args.recipient_id} from SendSafely package ` +
            `${args.package_id}? They lose access to the package.`);
        const denied = approvalGateError(approval, "remove this recipient's access to the package", {
            proceedWithoutPrompt: args.proceed_without_prompt,
        });
        if (denied)
            return denied;
        await removeRecipient(client, args.package_id, args.recipient_id);
        return jsonResult({
            status: "success",
            package_id: args.package_id,
            recipient_id: args.recipient_id,
        });
    });
}
export function registerRemoveRecipient(mcp, ctx) {
    mcp.registerTool("remove_recipient", {
        title: "Remove Recipient",
        description: "Remove a recipient from a SendSafely package by recipient ID. " +
            "On an unfinalized package this is silent. On a finalized package " +
            "the recipient loses access on their next request. Requires user " +
            "approval. Approval is collected via MCP elicitation. " +
            CONSENT_FALLBACK_INSTRUCTIONS,
        inputSchema: {
            package_id: packageIdSchema.describe("The unique SendSafely package ID."),
            recipient_id: recordIdSchema.describe("The unique recipient ID to remove."),
            proceed_without_prompt: proceedWithoutPromptSchema,
        },
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, safeHandler("remove_recipient", (args, extra) => handleRemoveRecipient(args, extra, ctx)));
}
