import {afterEach, describe, expect, it, vi} from "vitest";
import {createManageTeams, sendInvitations} from "./manageInvites";

afterEach(() => vi.unstubAllGlobals());

describe("checking an addition", () => {
    // A server without the check address refuses; it must never read a check as a real addition.
    it.each([[undefined, "participants/invitations/check"], ["t1", "teams/t1/invitations/check"]])("has its own address (team %s)", async (team, path) => {
        const fetched = vi.fn(async () => new Response(JSON.stringify({Status: {Code: 0, Message: "OK"}, Data: []}), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetched);
        await sendInvitations("e1", [{Email: "a@x.test"}], team, true, false, true);
        const [url, init] = fetched.mock.calls.at(-1) as unknown as [string, RequestInit];
        expect(String(url).endsWith(path)).toBe(true);
        expect(String(init.body)).not.toContain("DryRun");
    });

    it("checks teams at their own address too", async () => {
        const data = {Issues: [], Teams: [], Assigned: 0, Invited: 0, Unchanged: 0, NotSent: []};
        const fetched = vi.fn(async () => new Response(JSON.stringify({Status: {Code: 0, Message: "OK"}, Data: data}), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetched);
        await createManageTeams("e1", [], true);
        const [url, init] = fetched.mock.calls.at(-1) as unknown as [string, RequestInit];
        expect(String(url).endsWith("teams/batch/check")).toBe(true);
        expect(String(init.body)).not.toContain("DryRun");
    });
});
