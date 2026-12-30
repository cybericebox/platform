import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), apiOrigin: "https://api.example.org", requireApiOrigin: () => "https://api.example.org"}));

const {resetVersions} = await import("./versioned");
const results = await import("./manageResults");
const {isVersionConflict} = await import("./versionConflict");

const settings = {ScoreboardVisibility: 2, FreezeEnabled: false, FreezeMinutes: 60, LiveFreeze: true, FreezeStartMode: "before_finish", FreezeAt: null, ShowLastAnswer: true, ChartEnabled: true, ChartTeams: 10, RowsLimit: null, OpenedAt: null,
    Freeze: {Enabled: false, FrozenAt: null, FinishAt: null, OpenedAt: null, Active: false}};

beforeEach(() => resetVersions());
afterEach(() => vi.unstubAllGlobals());

describe("the version of the results settings", () => {
    it("is remembered by the read, sent by every write and refused after a foreign change", async () => {
        let version = 1;
        const sent: (string | undefined)[] = [];
        vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit = {}) => {
            const match = (init.headers as Record<string, string>)["If-Match"];
            if (init.method !== "GET") {
                sent.push(match);
                if (match && match !== `"${version}"`) return new Response(JSON.stringify({Status: {Code: 41103}}), {status: 409});
                version++;
            }
            return new Response(JSON.stringify({Data: settings}), {headers: {ETag: `"${version}"`}});
        }));
        const input = results.resultsSettingsInput(await results.getResultsSettings("e1"));
        await results.putResultsSettings("e1", input);
        await results.setResultsOpened("e1", true);
        await results.sendResultsNotice("e1");
        expect(sent).toEqual(['"1"', '"2"', '"3"']);
        version++;
        expect(isVersionConflict(await results.putResultsSettings("e1", input).catch(error => error))).toBe(true);
    });
});
