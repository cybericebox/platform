import {describe, expect, it} from "vitest";
import type {FormDelivery} from "@/api/manageRequirements";
import {audienceReady, countStates, decisionsFor, reasonValid} from "./requirementsModel";

const row = (State: FormDelivery["State"], Overdue = false) => ({State, Overdue}) as FormDelivery;

describe("decisions by state", () => {
    it("lets an answer that waits be accepted, returned or waived, an open one only waived, a settled one nothing", () => {
        expect(decisionsFor("submitted")).toEqual(["accept", "return", "waive"]);
        expect(decisionsFor("pending")).toEqual(["waive"]);
        expect(decisionsFor("returned")).toEqual(["waive"]);
        for (const state of ["accepted", "waived", "declined"] as const) expect(decisionsFor(state)).toEqual([]);
    });
});

describe("counts", () => {
    it("counts every state and the overdue ones apart", () => {
        expect(countStates([row("pending", true), row("pending"), row("submitted"), row("accepted")])).toMatchObject({pending: 2, submitted: 1, accepted: 1, overdue: 1});
    });
});

describe("reason", () => {
    it("is 1 to 1000 characters after trimming", () => {
        expect(reasonValid("   ")).toBe(false);
        expect(reasonValid(" ok ")).toBe(true);
        expect(reasonValid("я".repeat(1000))).toBe(true);
        expect(reasonValid("я".repeat(1001))).toBe(false);
    });
});

describe("audience", () => {
    it("needs what its kind asks for", () => {
        expect(audienceReady("all_participants", 0, "", "equals", "", "")).toBe(true);
        expect(audienceReady("teams_below_size", 0, "", "equals", "", "")).toBe(false);
        expect(audienceReady("teams_below_size", 3, "", "equals", "", "")).toBe(true);
        expect(audienceReady("by_answer", 0, "", "equals", "x", "")).toBe(false);
        expect(audienceReady("by_answer", 0, "age", "equals", "", "")).toBe(false);
        expect(audienceReady("by_answer", 0, "age", "present", "", "")).toBe(true);
        expect(audienceReady("by_answer", 0, "age", "any", "", " , ")).toBe(false);
        expect(audienceReady("by_answer", 0, "age", "any", "", "a, b")).toBe(true);
    });
});
