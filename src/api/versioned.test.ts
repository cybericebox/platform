import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.example.org"}));

const {resetVersions, versionOfTime} = await import("./versioned");
const manage = await import("./manage");
const {isVersionConflict} = await import("./versionConflict");

// The server: one versioned object; a write with another version than the current one is refused.
function server() {
    let version = 1;
    const sent: (string | undefined)[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit = {}) => {
        const match = (init.headers as Record<string, string>)["If-Match"];
        if (init.method && init.method !== "GET") {
            sent.push(match);
            if (match && match !== `"${version}"`) return new Response(JSON.stringify({Status: {Code: 41103}}), {status: 409});
            version++;
        }
        return new Response(JSON.stringify({Data: {Mode: 0, MinPercent: 20, FloorAtPercent: 0, ForceEventScoring: false, PointsByDifficulty: {elementary: 50, trivial: 75, easy: 100, medium: 200, hard: 300, insane: 500}, UpdatedAt: ""}}), {headers: {ETag: `"${version}"`}});
    });
    vi.stubGlobal("fetch", fetchMock);
    return {sent, foreign: () => { version++; }};
}
const input = {Mode: 0 as const, MinPercent: 20, FloorAtPercent: 0, ForceEventScoring: false, PointsByDifficulty: {elementary: 50, trivial: 75, easy: 100, medium: 200, hard: 300, insane: 500}};

beforeEach(() => resetVersions());
afterEach(() => vi.unstubAllGlobals());

describe("versioned writes", () => {
    it("sends each of two quick changes with the version the one before it got", async () => {
        const api = server();
        await manage.getManageScoring("e1");
        await Promise.all([manage.putManageScoring("e1", input), manage.putManageScoring("e1", input)]);
        expect(api.sent).toEqual(['"1"', '"2"']);
    });

    it("refuses a write over a foreign change until the object is read again", async () => {
        const api = server();
        await manage.getManageScoring("e1");
        api.foreign();
        for (let attempt = 0; attempt < 2; attempt++) {
            const failure = await manage.putManageScoring("e1", input).catch(error => error);
            expect(isVersionConflict(failure)).toBe(true);
        }
        await manage.getManageScoring("e1");
        await manage.putManageScoring("e1", input);
        expect(api.sent).toEqual(['"1"', '"1"', '"2"']);
    });

    it("shares one version between the schedule and the scoring, which the server keeps on the event", async () => {
        const api = server();
        await manage.getManageScoring("e1");
        await manage.putManageScoring("e1", input);
        await manage.putManageLifecycle("e1", {JoinPolicy: 0, PublishAt: null, StartAt: null, FinishAt: null, WithdrawAt: null}).catch(() => undefined);
        expect(api.sent).toEqual(['"1"', '"2"']);
    });

    it("renders the moment of a write as the server renders its version", () => {
        expect(versionOfTime("1970-01-01T00:00:01.000002Z")).toBe('"1000002"');
        expect(versionOfTime("1970-01-01T03:00:01.5+03:00")).toBe('"1500000"');
        expect(versionOfTime("1970-01-01T00:00:01Z")).toBe('"1000000"');
        expect(versionOfTime("")).toBe("");
    });
});
