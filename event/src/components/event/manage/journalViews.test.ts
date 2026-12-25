import {describe, expect, it} from "vitest";
import {journalFiltersFromParams} from "./journalViews";

const id = "00000000-0000-4000-8000-000000000001";

describe("filters preset by a link to the attempts log", () => {
    it("takes the person, the team and the task when they are ids", () => {
        expect(journalFiltersFromParams({participantId: id, teamId: id, challengeId: id})).toEqual({participantID: id, teamID: id, challengeID: id});
    });

    it("ignores what is not an id", () => {
        expect(journalFiltersFromParams({participantId: "x", teamId: "y"})).toEqual({});
    });
});
