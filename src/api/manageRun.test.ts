import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));

const {cancelRunStart, clearTeamExtension, extendRun, getRunState, setTeamExtension, startRun} = await import("./manageRun");

const reply = (data: unknown, status = 200) => new Response(JSON.stringify({Data: data}), {status, headers: {"Content-Type": "application/json"}});
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals(); });

const call = () => ({url: fetchMock.mock.calls[0][0] as string, init: fetchMock.mock.calls[0][1] as RequestInit});
const base = "https://api.test/api/events/e1/manage";

describe("the run client", () => {
    it("reads the state with defaults for what the server leaves out", async () => {
        fetchMock.mockResolvedValue(reply({ServerNow: "2026-10-01T10:00:00Z", Phase: "before", StartMode: "button"}));
        const state = await getRunState("e1");
        expect(call().url).toBe(`${base}/run`);
        expect(state).toMatchObject({Phase: "before", StartMode: "button", CountdownSeconds: 10, HasFollowingParts: false, Part: null, Opens: [], Readiness: {Issues: []}});
    });
    it("falls back to «before» for a phase it does not know", async () => {
        fetchMock.mockResolvedValue(reply({ServerNow: "2026-10-01T10:00:00Z", Phase: "paused"}));
        expect((await getRunState("e1")).Phase).toBe("before");
    });
    it("presses start and returns T0", async () => {
        fetchMock.mockResolvedValue(reply({StartedAt: "2026-10-01T10:00:10Z", ServerNow: "2026-10-01T10:00:00Z"}));
        expect(await startRun("e1", {PartID: "p1"})).toEqual({StartedAt: "2026-10-01T10:00:10Z", ServerNow: "2026-10-01T10:00:00Z"});
        expect(call().url).toBe(`${base}/run/start`);
        expect(call().init.method).toBe("POST");
        expect(JSON.parse(call().init.body as string)).toEqual({PartID: "p1"});
    });
    it("cancels the start, extends the end and sets the extension of one team", async () => {
        fetchMock.mockImplementation(async () => reply({}));
        await cancelRunStart("e1");
        expect(fetchMock.mock.calls[0][0]).toBe(`${base}/run/start/cancel`);
        await extendRun("e1", {Minutes: 30, ShiftFollowing: true});
        expect(fetchMock.mock.calls[1][0]).toBe(`${base}/run/extend`);
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({Minutes: 30, ShiftFollowing: true});
        await setTeamExtension("e1", "t1", {Until: "2026-10-01T18:30:00Z", Reason: "network"});
        expect(fetchMock.mock.calls[2][0]).toBe(`${base}/teams/t1/extension`);
        expect(fetchMock.mock.calls[2][1].method).toBe("PUT");
        await clearTeamExtension("e1", "t1");
        expect(fetchMock.mock.calls[3][1].method).toBe("DELETE");
    });
    it("throws the manage error of a refused press", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({Code: 1, Message: "x"}), {status: 409, headers: {"Content-Type": "application/json"}}));
        await expect(startRun("e1")).rejects.toMatchObject({status: 409});
    });
});
