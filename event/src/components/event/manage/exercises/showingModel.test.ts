import {describe, expect, it} from "vitest";
import {blockerOf, SHOWING} from "./showingModel";

const entry = (ID: string, OpenMode: number, After: string[] = []) => ({ID, ExerciseName: ID.toUpperCase(), OpenMode, After});

describe("blockerOf", () => {
    const all = [entry("x", SHOWING.notChosen), entry("a", SHOWING.atStart, ["x"]), entry("b", SHOWING.atStart, ["a"]), entry("c", SHOWING.atStart), entry("d", SHOWING.atStart, ["c"])];
    const of = (id: string) => blockerOf(all.find(item => item.ID === id)!, all);
    it("names the module it comes after when that one never shows, also through a chain", () => {
        expect([of("a"), of("b")]).toEqual(["X", "A"]);
    });
    it("says nothing for a module that will open, or is not chosen itself", () => {
        expect([of("c"), of("d"), of("x")]).toEqual(["", "", ""]);
    });
});
