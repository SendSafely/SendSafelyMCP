import { z } from "zod";
export declare const PACKAGE_ID_PATTERN: RegExp;
export declare function isPackageIdOrCode(value: string): boolean;
export declare const packageIdSchema: z.ZodString;
export declare const recordIdSchema: z.ZodString;
export declare const checksumSchema: z.ZodString;
