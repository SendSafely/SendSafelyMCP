import { packageIdSchema } from "../idSchemas.js";
import { jsonResult } from "../jsonResult.js";
import { stripPackageSecrets } from "../store/packageSecretCache.js";
import { runTool } from "../runTool.js";
import { safeHandler } from "../safeHandler.js";
import { packageInformation } from "../sdk/sdkPromise.js";
import { classifyPackageSendState, classifyPickupState, } from "../utils/packageSendState.js";
export async function handleGetPackageInformation(args, extra, ctx) {
    return runTool("get_package_information", "Failed to retrieve package information", async () => {
        const client = await ctx.getClient(extra);
        const info = await packageInformation(client, args.package_id);
        const classified = info.state !== undefined && info.packageType !== "WORKSPACE";
        const pickupStatus = classified
            ? classifyPickupState(info.state)
            : undefined;
        return jsonResult({
            status: "success",
            ...(classified
                ? { send_status: classifyPackageSendState(info.state) }
                : {}),
            ...(pickupStatus !== undefined ? { pickup_status: pickupStatus } : {}),
            package_info: stripPackageSecrets(info),
        });
    });
}
export function registerGetPackageInformation(mcp, ctx) {
    mcp.registerTool("get_package_information", {
        title: "Get Package Information",
        description: "Retrieve metadata for a SendSafely package by package ID. " +
            "Returns subject, sender, recipients, files, state, timestamps, " +
            "and — for TRANSFER and DROPZONE packages — per-recipient download " +
            "and view history under `recipients[].confirmations` (one entry " +
            "per recipient access event; surfaced to senders in the SendSafely " +
            "UI as the recipient's \"Recipient History\"). For WORKSPACE " +
            "packages, recipient activity is NOT carried " +
            "here; call get_activity_log for the Workspace's full Activity " +
            "Log instead. Use `packageType` on the response to decide. " +
            "Read `send_status` rather than the raw `state`: \"sent\" (any " +
            "PACKAGE_STATE_ACTIVE_* state), \"unsent\" (a draft), \"expired\", " +
            "\"deleted\" or \"unknown\"; it is omitted for WORKSPACE packages, " +
            "which are never sent, and when the API returns no state. The " +
            "_INCOMPLETE / _PARTIALLY_COMPLETE / _COMPLETE suffix " +
            "only tracks recipient pickup, reported for sent, expired and " +
            "deleted packages as `pickup_status`: waiting_for_pickup (sent, " +
            "nobody has downloaded yet), pickup_in_progress, pickup_complete, " +
            "or not_picked_up (expired or deleted before anyone downloaded). " +
            "This tool doesn't return the package Keycode, so it can't be " +
            "used to unlock or read package contents.",
        inputSchema: {
            package_id: packageIdSchema.describe("The unique SendSafely package ID."),
        },
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, safeHandler("get_package_information", (args, extra) => handleGetPackageInformation(args, extra, ctx)));
}
