import {describe, expect, it} from "vitest";
import {modulePlan, moduleState} from "./modulePlanning";

const now = Date.parse("2026-12-26T12:00:00Z");
const start = "2026-12-27T10:00:00Z";
const moduleOf = (patch: object = {}) => ({OpenMode: 0, OpenedAt: null, ShownAt: null, StageID: null, ...patch});
const part = (patch: object = {}) => ({State: "upcoming", StartMode: 0, StartedAt: null, OpensAt: "2026-12-26T15:00:00Z", ...patch}) as never;

describe("what keeps a module from the participants", () => {
    it("is nothing once it shows", () => {
        expect(modulePlan(moduleOf({ShownAt: "2026-12-26T11:00:00Z"}), undefined, true, start, now)).toBeNull();
    });
    it("is the plan nobody made, and the button nobody pressed", () => {
        expect(modulePlan(moduleOf({OpenMode: 4}), undefined, true, start, now)).toEqual({at: null});
        expect(modulePlan(moduleOf({OpenMode: 2}), undefined, true, start, now)).toEqual({at: null});
    });
    it("is the start of the event before it", () => {
        expect(modulePlan(moduleOf(), undefined, false, start, now)).toEqual({at: start});
    });
    it("is the later of its own moment and the start of its part", () => {
        expect(modulePlan(moduleOf({ShownAt: "2026-12-26T13:00:00Z"}), part(), true, start, now)).toEqual({at: "2026-12-26T15:00:00Z"});
    });
    it("has no moment while its part waits for the button", () => {
        expect(modulePlan(moduleOf(), part({StartMode: 1}), true, start, now)).toEqual({at: null});
    });
});

describe("where a module stands for the participants", () => {
    const set = (patch: object = {}) => ({ID: "a", ExerciseName: "Web", OpenMode: 0, OpenedAt: null, ShownAt: "2026-12-26T11:00:00Z", StageID: null, After: null, CloseAt: null, CloseAfterSeconds: null, ...patch});
    const state = (patch: object = {}, others: ReturnType<typeof set>[] = [], started = true) => moduleState(set(patch), [set(patch), ...others], undefined, started, start, now);
    it("is a problem when nothing is chosen for it, or for the module it comes after", () => {
        expect(state({OpenMode: 4})).toEqual({kind: "unset"});
        expect(state({After: ["b"]}, [set({ID: "b", ExerciseName: "Base", OpenMode: 4})])).toEqual({kind: "blocked", after: "Base"});
    });
    it("waits for the button, or for its moment", () => {
        expect(state({OpenMode: 2, ShownAt: null})).toEqual({kind: "manual"});
        expect(state({ShownAt: null}, [], false)).toEqual({kind: "opens", at: start});
    });
    it("is on the page until its closing moment", () => {
        expect(state()).toEqual({kind: "now"});
        expect(state({CloseAfterSeconds: 7200})).toEqual({kind: "now"});
        expect(state({CloseAfterSeconds: 600})).toEqual({kind: "closed"});
        expect(state({CloseAt: "2026-12-26T11:30:00Z"})).toEqual({kind: "closed"});
    });
});
