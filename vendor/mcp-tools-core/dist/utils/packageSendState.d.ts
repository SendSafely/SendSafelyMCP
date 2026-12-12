export type PackageSendState = "unsent" | "sent" | "deleted" | "expired" | "unknown";
export declare function classifyPackageSendState(state: string | undefined): PackageSendState;
export type PackagePickupState = "waiting_for_pickup" | "not_picked_up" | "pickup_in_progress" | "pickup_complete";
export declare function classifyPickupState(state: string | undefined): PackagePickupState | undefined;
