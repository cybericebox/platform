import {describe, expect, it} from "vitest";
import {registrationTabFromParam, registrationTabHref} from "./registrationTabs";

describe("registration page views", () => {
    it("opens the answers only when they are offered", () => {
        expect(registrationTabFromParam("answers", true)).toBe("answers");
        expect(registrationTabFromParam("answers", false)).toBe("registration");
        expect(registrationTabFromParam("participant-fields", true)).toBe("registration");
        expect(registrationTabFromParam(undefined, true)).toBe("registration");
        expect(registrationTabHref("registration")).toBe("/manage/registration");
        expect(registrationTabHref("answers")).toBe("/manage/registration?tab=answers");
    });
});
