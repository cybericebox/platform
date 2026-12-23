import { describe, expect, it } from "vitest";
import { stepUpFresh } from "./stepUp";

const status = (method: string | null, HasSecondFactor: boolean, minutes = 1) =>
    ({ HasSecondFactor, TOTPEnabled: HasSecondFactor, Passkeys: 0, StepUpMethod: method, StepUpExpiresAt: new Date(Date.now() + minutes * 60_000).toISOString() });

describe("a confirmation made elsewhere", () => {
    it("counts for an account with a factor only when it was made with the factor", () => {
        expect(stepUpFresh(status("totp", true))).toBe(true);
        expect(stepUpFresh(status("passkey", true))).toBe(true);
        expect(stepUpFresh(status("recovery-code", true))).toBe(false);
        expect(stepUpFresh(status("password", true))).toBe(false);
    });
    it("counts any fresh one without a factor, and none that ran out", () => {
        expect(stepUpFresh(status("password", false))).toBe(true);
        expect(stepUpFresh(status("totp", true, -1))).toBe(false);
        expect(stepUpFresh(status(null, false))).toBe(false);
    });
});
