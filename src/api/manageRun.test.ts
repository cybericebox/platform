import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));

const {cancelRun, extendRun, getRunPulse, getRunState, pressRun} = await import("./manageRun");

const part = {PartID: null, Name: "Cup", Kind: 0, StartMode: 1, Phase: "waiting", StartAt: "2026-10-01T11:00:00Z", EndAt: "2026-10-01T18:00:00Z", CountdownSeconds: 10, CanCancel: false,
    Press: {T0: "2026-10-01T10:00:10Z", EndKeepDuration: "2026-10-01T17:00:10Z", EndKeepEnd: "2026-10-01T18:00:00Z", ShiftSeconds: -3590}};
const state = (over: Record<string, unknown> = {}) => ({Now: "2026-10-01T10:00:00Z", Event: part, Parts: [], Readiness: {Ready: true, UnpublishedTasks: 0, UnpublishedTaskNames: [], StandsNotReady: 0, Teams: []}, ...over});
const reply = (data: unknown, status = 200) => new Response(JSON.stringify({Data: data}), {status, headers: {"Content-Type": "application/json"}});
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals(); });

const base = "https://api.test/api/events/e1/manage";
const call = (index = 0) => ({url: fetchMock.mock.calls[index][0] as string, init: fetchMock.mock.calls[index][1] as RequestInit});

describe("the run pulse client", () => {
    it("reads the pulse, fills the lists and takes an unknown reason as a failed stand", async () => {
        fetchMock.mockResolvedValue(reply({AsOf: "2026-10-01T10:00:00Z", Teams: {Active: 2, Total: 5}, Solves: 3, LastSolveAt: null, FailedStands: [{TeamID: "00000000-0000-4000-8000-000000000001", TeamName: "A", ChallengeID: "00000000-0000-4000-8000-000000000002", ChallengeName: "Web", ReasonCode: "something_new", Device: ""}], SameWrongAnswers: null, Stuck: null, Unopened: null}));
        const pulse = await getRunPulse("e1");
        expect(call().url).toBe(`${base}/run/pulse`);
        expect(pulse.Teams).toEqual({Active: 2, Total: 5});
        expect(pulse.FailedStands[0].ReasonCode).toBe("lab_failed");
        expect(pulse).toMatchObject({SameWrongAnswers: [], Stuck: [], Unopened: [], AnswersAllowed: false, LastSolveAt: null});
    });
});

describe("the run client", () => {
    it("reads the event, its parts and the readiness", async () => {
        fetchMock.mockResolvedValue(reply(state({Parts: [{...part, PartID: "00000000-0000-4000-8000-000000000001", Name: "Day 1"}]})));
        const run = await getRunState("e1");
        expect(call().url).toBe(`${base}/run`);
        expect(run.Event.Phase).toBe("waiting");
        expect(run.Event.Press).toMatchObject({EndKeepDuration: "2026-10-01T17:00:10Z", ShiftSeconds: -3590});
        expect(run.Parts[0].Name).toBe("Day 1");
        expect(run.Readiness.Ready).toBe(true);
    });
    it("falls back to «upcoming» for a phase it does not know and fills the lists", async () => {
        fetchMock.mockResolvedValue(reply({Now: "2026-10-01T10:00:00Z", Event: {...part, Phase: "paused", Press: null}, Parts: null, Readiness: {}}));
        const run = await getRunState("e1");
        expect(run.Event.Phase).toBe("upcoming");
        expect(run.Parts).toEqual([]);
        expect(run.Readiness).toMatchObject({Ready: true, UnpublishedTaskNames: [], Teams: []});
    });
    it("presses with the end choice and the start-anyway flag, and gets the state back", async () => {
        fetchMock.mockResolvedValue(reply(state({Event: {...part, Phase: "countdown", Press: null, CanCancel: true}})));
        const run = await pressRun("e1", {PartID: null, KeepEnd: true, StartAnyway: true});
        expect(call().url).toBe(`${base}/run/start`);
        expect(call().init.method).toBe("POST");
        expect(JSON.parse(call().init.body as string)).toEqual({PartID: null, KeepEnd: true, StartAnyway: true});
        expect(run.Event).toMatchObject({Phase: "countdown", CanCancel: true});
    });
    it("cancels and extends", async () => {
        fetchMock.mockImplementation(async () => reply(state()));
        await cancelRun("e1", {PartID: "p1"});
        expect(call(0).url).toBe(`${base}/run/start/cancel`);
        expect(JSON.parse(call(0).init.body as string)).toEqual({PartID: "p1"});
        await extendRun("e1", {Minutes: 30});
        expect(call(1).url).toBe(`${base}/run/extend`);
        expect(JSON.parse(call(1).init.body as string)).toEqual({Minutes: 30});
    });
    it("throws the manage error of a refused press", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({Code: 1, Message: "x"}), {status: 409, headers: {"Content-Type": "application/json"}}));
        await expect(pressRun("e1", {})).rejects.toMatchObject({status: 409});
    });
});
