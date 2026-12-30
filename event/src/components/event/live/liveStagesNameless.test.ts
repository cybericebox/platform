import {describe, expect, it} from "vitest";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveCurrentStage, liveStageSubtitle, liveTimerState} from "./liveStages";

const at = (hour: number) => Date.parse(`2026-10-01T${String(hour).padStart(2, "0")}:00:00Z`);
const iso = (hour: number) => new Date(at(hour)).toISOString();
const event = {StartTime: iso(10), FinishTime: null} as unknown as PublicEventInfo;

describe("parts without a name or an end on the live screen", () => {
    const stages = [{Name: "", OpensAt: iso(10), ClosesAt: iso(12)}, {Name: "", OpensAt: iso(13), ClosesAt: null}];

    it("counts a part without a name by its number, and keeps the title silent about it", () => {
        const state = liveTimerState({id: "t", source: "auto"} as never, event, stages, at(11), null);
        expect(state.label).toBe("Частина 1 закінчиться через");
        expect(liveStageSubtitle(stages, at(11))).toBe("");
        expect(liveStageSubtitle(stages, at(12))).toBe("");
    });
    it("keeps a last part with no end running, and counts the event instead", () => {
        expect(liveCurrentStage(stages, at(20))).toBe(stages[1]);
        expect(liveTimerState({source: "auto"} as never, event, stages, at(20), null).mode).toBe("elapsed");
    });
});
