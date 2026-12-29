import {describe, expect, it} from "vitest";
import {eventRunning} from "./tasksClosing";

const now = Date.parse("2026-12-29T12:00:00Z");

describe("closing the tasks is asked about only while the event runs", () => {
    it("not before the start, yes during, not after the finish", () => {
        expect(eventRunning({Status: 1, FinishTime: null}, now)).toBe(false);
        expect(eventRunning({Status: 2, FinishTime: null}, now)).toBe(true);
        expect(eventRunning({Status: 2, FinishTime: "2026-12-29T13:00:00Z"}, now)).toBe(true);
        expect(eventRunning({Status: 3, FinishTime: "2026-12-29T11:00:00Z"}, now)).toBe(false);
    });
});
