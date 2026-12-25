import {expect} from "vitest";

// A call that must be refused with a status (and a detail code when it is given).
export async function refused(call: Promise<unknown>, status: number, code?: number) {
    try { await call; } catch (error) {
        const failure = error as {status?: number; code?: number; message?: string};
        expect(failure.status, "status of " + String(failure.message)).toBe(status);
        if (code !== undefined) expect(failure.code, "code of " + String(failure.message)).toBe(code);
        return;
    }
    throw new Error("expected a refusal " + status + ", the call succeeded");
}
