import { jsonError } from "./jsonResult.js";
import { oauthFailureKind, recordOAuthFailure } from "./sdk/oauthError.js";
let toolErrorLogger = (entry) => {
    process.stderr.write(`[ERROR] tool=${entry.toolName} session=${entry.sessionId ?? "stdio"}: ${entry.message}\n`);
};
export function setToolErrorLogger(logger) {
    toolErrorLogger = logger;
}
let requiredScopeLookup = () => undefined;
export function setRequiredScopeLookup(lookup) {
    requiredScopeLookup = lookup;
}
function insufficientScopeError(toolName) {
    const scope = requiredScopeLookup(toolName);
    const needed = scope === undefined
        ? `an OAuth scope required by ${toolName}`
        : scope.includes(" ")
            ? `the OAuth scopes required by ${toolName} (${scope})`
            : `the OAuth scope required by ${toolName} (${scope})`;
    return jsonError(`Authorization failed: the SendSafely connection is missing ${needed}. ` +
        "Reconnect the SendSafely connector and approve the requested permissions, then try again.", scope !== undefined ? { required_scope: scope } : undefined);
}
export function safeHandler(toolName, fn) {
    return async (args, extra) => {
        try {
            return await fn(args, extra);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const correlationId = extra.authInfo?.extra?.["correlationId"];
            const oauthKind = oauthFailureKind(err);
            if (oauthKind !== undefined) {
                recordOAuthFailure(extra.authInfo?.extra, oauthKind);
            }
            toolErrorLogger({
                toolName,
                ...(extra.sessionId !== undefined && { sessionId: extra.sessionId }),
                ...(typeof correlationId === "string" && { correlationId }),
                message: msg,
            });
            if (oauthKind === "insufficient_scope")
                return insufficientScopeError(toolName);
            if (oauthKind !== undefined)
                return jsonError(msg);
            return jsonError(`Internal error in ${toolName}. See server logs.`);
        }
    };
}
