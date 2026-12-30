import {describe, expect, it} from "vitest";
import {atLabel, timeLabel} from "./nowModel";

const now = new Date(2026, 11, 26, 10, 0).getTime();
const today = new Date(2026, 11, 26, 18, 0).toISOString();
const later = new Date(2026, 11, 30, 18, 0).toISOString();

describe("a moment inside a sentence", () => {
    it("puts the preposition before the clock, never before the date", () => {
        expect(atLabel(today, now)).toBe("о 18:00");
        expect(atLabel(later, now)).toBe("30 грудня о 18:00");
        expect(timeLabel(later, now)).toBe("30 грудня 18:00");
        expect(atLabel(null, now)).toBe("");
    });
});
