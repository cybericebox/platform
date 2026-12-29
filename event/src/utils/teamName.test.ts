import {describe, expect, it} from "vitest";
import {ownTeamSchema} from "@/types/ownTeam";

const team = {ID: "01900000-0000-4000-8000-000000000002", Name: "moderators:01900000-0000-7000-8000-000000000001", MemberCount: 1};

describe("the name of the organisers' team", () => {
    it("is said by the interface for the team the server flags", () => {
        expect(ownTeamSchema.parse({...team, Moderators: true}).Name).toBe("Команда організаторів");
    });
    it("is never guessed from a name", () => {
        expect(ownTeamSchema.parse(team).Name).toBe(team.Name);
    });
});
