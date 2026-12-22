import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {deleteAssignment, remindAssignment, setAssignmentRemind} from "./manageRequirements";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.example.test"}));

const answer = (data: unknown) => vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({Status: {Code: 10000, Message: "Success"}, Data: data}), {status: 200, headers: {"Content-Type": "application/json"}}));

// The answers of the server as handler/event/handler.go writes them: the switch and the deletion say only {ok: true}.
describe("the commands of a rule read the answers of the server", () => {
    beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
    afterEach(() => vi.unstubAllGlobals());
    it("switches the reminders", async () => {
        answer({ok: true});
        await expect(setAssignmentRemind("e", "f", "a", true)).resolves.toBeUndefined();
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://api.example.test/api/events/e/manage/forms/f/assignments/a/remind");
        expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({method: "PUT", body: JSON.stringify({Enabled: true})});
    });
    it("reminds by hand and says how many", async () => {
        answer({Reminded: 3});
        await expect(remindAssignment("e", "f", "a")).resolves.toBe(3);
    });
    it("deletes a rule", async () => {
        answer({ok: true});
        await expect(deleteAssignment("e", "f", "a")).resolves.toBeUndefined();
    });
});
