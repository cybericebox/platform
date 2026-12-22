import {ApiErrorCode} from "@/api/apiErrors";

// 409 "the event was modified": the version the write sent is no longer the current one.
export function isVersionConflict(error: unknown): boolean {
    const {status, code} = (error ?? {}) as {status?: unknown; code?: unknown};
    return status === 409 && typeof code === "number" && code % 10000 === ApiErrorCode.EventModified;
}
