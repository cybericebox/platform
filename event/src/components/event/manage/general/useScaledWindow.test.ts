import {describe, expect, it} from "vitest";
import {windowScale} from "./useScaledWindow";

describe("windowScale", () => {
    it("never draws the page larger than life", () => {
        expect(windowScale(2000, 900)).toBe(1);
    });
    it("keeps at least 960px of page in a narrow frame", () => {
        expect(700 / windowScale(700, 600)).toBe(960);
    });
    it("shows more of the page in a low frame, down to a readable size", () => {
        expect(windowScale(1300, 360)).toBeCloseTo(360 / 430);
        expect(windowScale(1300, 200)).toBe(0.66);
    });
    it("draws a phone's page in a phone's frame", () => {
        expect(320 / windowScale(320, 500)).toBeCloseTo(390);
    });
});
