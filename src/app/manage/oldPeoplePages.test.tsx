import {beforeEach, describe, expect, it, vi} from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({redirect}));

const {default: ParticipantsPage} = await import("./participants/page");
const {default: TeamsPage} = await import("./teams/page");

beforeEach(() => redirect.mockReset());

describe("the old pages of participants and teams", () => {
    it("lead to the page of people", async () => {
        await ParticipantsPage({searchParams: Promise.resolve({})});
        expect(redirect).toHaveBeenLastCalledWith("/manage/people");
        TeamsPage();
        expect(redirect).toHaveBeenLastCalledWith("/manage/people?view=teams");
    });

    it("keep a link to one participant pointing at that person", async () => {
        await ParticipantsPage({searchParams: Promise.resolve({participant: "abc"})});
        expect(redirect).toHaveBeenLastCalledWith("/manage/people?person=abc");
    });
});
