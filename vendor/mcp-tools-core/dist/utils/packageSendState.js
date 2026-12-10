export function classifyPackageSendState(state) {
    if (state === undefined)
        return "unsent";
    if (state === "PACKAGE_STATE_TEMP" || state === "PACKAGE_STATE_IN_PROGRESS") {
        return "unsent";
    }
    if (state.startsWith("PACKAGE_STATE_ACTIVE_"))
        return "sent";
    if (state.startsWith("PACKAGE_STATE_DELETED_"))
        return "deleted";
    if (state.startsWith("PACKAGE_STATE_EXPIRED_"))
        return "expired";
    return "unknown";
}
export function classifyPickupState(state) {
    if (state === undefined)
        return undefined;
    const sendState = classifyPackageSendState(state);
    if (sendState === "unsent" || sendState === "unknown")
        return undefined;
    if (state.endsWith("_PARTIALLY_COMPLETE"))
        return "pickup_in_progress";
    if (state.endsWith("_INCOMPLETE")) {
        return sendState === "sent" ? "waiting_for_pickup" : "not_picked_up";
    }
    if (state.endsWith("_COMPLETE"))
        return "pickup_complete";
    return undefined;
}
