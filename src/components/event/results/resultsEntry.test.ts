import {describe, expect, it} from "vitest";
import {resultsHref, type ResultsSource} from "./resultsEntry";
import type {ResultsAvailability} from "@/types/resultsAvailability";

const source = (availability: ResultsAvailability, extra: Partial<ResultsSource> = {}): ResultsSource =>
    ({CanViewResults: availability === "available", ResultsAvailability: availability, ResultsPage: "", ResultsPageOwn: false, ...extra});
const guest = {staff: false, started: true};

describe("resultsHref", () => {
    it("leads to the built-in page only one who may see the results", () => {
        expect(resultsHref(source("available"), guest)).toBe("/scoreboard");
        expect(resultsHref(source("hidden"), guest)).toBeNull();
        expect(resultsHref(source("participants_only"), guest)).toBeNull();
    });

    it("has nothing before the start, for the staff too", () => {
        expect(resultsHref(source("not_started"), {staff: false, started: false})).toBeNull();
        expect(resultsHref(source("hidden"), {staff: true, started: false})).toBeNull();
        expect(resultsHref(source("not_started"), guest)).toBe("/scoreboard");
    });

    it("shows the staff what is hidden from the others", () => {
        expect(resultsHref(source("hidden"), {staff: true, started: true})).toBe("/scoreboard");
    });

    it("leads to the own page instead, and nowhere when the viewer may not open it", () => {
        expect(resultsHref(source("available", {ResultsPage: "final", ResultsPageOwn: true}), guest)).toBe("/final");
        expect(resultsHref(source("available", {ResultsPageOwn: true}), guest)).toBeNull();
    });

    it("takes the availability of the simulated visitor", () => {
        expect(resultsHref(source("participants_only"), {...guest, availability: "available"})).toBe("/scoreboard");
    });

    it("stays silent for an API without the built-in page", () => {
        expect(resultsHref({CanViewResults: true}, guest)).toBeNull();
    });
});
