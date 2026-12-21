import { z } from "zod";
export const PACKAGE_ID_PATTERN = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const PACKAGE_ID_OR_CODE_PATTERN = /^(?:[A-Z0-9]{4}-[A-Z0-9]{4}|[A-Za-z0-9_-]{43})$/;
const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const CHECKSUM_PATTERN = /^[0-9a-fA-F]{64}$/;
export function isPackageIdOrCode(value) {
    return PACKAGE_ID_OR_CODE_PATTERN.test(value);
}
export const packageIdSchema = z
    .string()
    .regex(PACKAGE_ID_OR_CODE_PATTERN, {
    error: "Expected a SendSafely package ID in the XXXX-XXXX format " +
        "(uppercase letters and digits)",
});
export const recordIdSchema = z
    .string()
    .regex(UUID_PATTERN, {
    error: "Expected the 36-character ID SendSafely returned (a UUID)",
});
export const checksumSchema = z
    .string()
    .regex(CHECKSUM_PATTERN, {
    error: "Expected the 64-character hex checksum",
});
