import {describe, expect, it} from "vitest";
import {dynamicErrors, dynamicValid, staticPointsValid} from "./scoringModel";

describe("scoring validation", () => {
    it("requires static points above zero", () => {
        expect(staticPointsValid("", true)).toBe(false);
        expect(staticPointsValid("0", true)).toBe(false);
        expect(staticPointsValid("1.5", true)).toBe(false);
        expect(staticPointsValid("100", true)).toBe(true);
        expect(staticPointsValid("999", true)).toBe(true);
        expect(staticPointsValid("1000", true)).toBe(false);
    });

    it("reports each dynamic field on its own", () => {
        expect(dynamicErrors({Mode: 1, MinPercent: 20, FloorAtPercent: 50})).toEqual({min: "", floor: ""});
        expect(dynamicErrors({Mode: 2, MinPercent: 101, FloorAtPercent: 101})).toEqual({min: "Ціле число від 0 до 100.", floor: "Ціле число від 1 до 100."});
        // Points may decay to 0.
        expect(dynamicValid({Mode: 1, MinPercent: 0, FloorAtPercent: 50})).toBe(true);
        // Time decay has no threshold.
        expect(dynamicValid({Mode: 3, MinPercent: 20, FloorAtPercent: 0})).toBe(true);
        expect(dynamicValid({Mode: 1, MinPercent: Number.NaN, FloorAtPercent: 50})).toBe(false);
    });
});
