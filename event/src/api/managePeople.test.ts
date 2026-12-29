import {describe, expect, it, vi} from "vitest";

const api = vi.hoisted(() => ({people: vi.fn()}));
vi.mock("@/api/manageParticipants", () => ({getManageParticipants: (...args: unknown[]) => api.people(...args)}));
const {loadPeople, PEOPLE_LIMIT} = await import("./managePeople");

describe("loadPeople", () => {
    it("says that it stopped before the end, and only then", async () => {
        api.people.mockResolvedValue({Items: [], NextCursor: "next"});
        expect((await loadPeople("e1", false)).truncated).toBe(true);
        expect(api.people).toHaveBeenCalledTimes(PEOPLE_LIMIT / 100);
        api.people.mockResolvedValue({Items: []});
        expect((await loadPeople("e1", false)).truncated).toBe(false);
    });
});
