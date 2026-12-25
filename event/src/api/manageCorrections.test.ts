import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
const {applyCorrection, listCorrections, previewCorrection} = await import("./manageCorrections");

const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals(); });
const reply = (data: unknown) => new Response(JSON.stringify({Data: data}), {status: 200, headers: {"Content-Type": "application/json"}});
const ID = "00000000-0000-4000-8000-000000000001";

describe("the corrections client", () => {
    it("previews and applies with the fingerprint, and lists newest first as the server gives them", async () => {
        fetchMock.mockResolvedValueOnce(reply({Fingerprint: "f", Teams: null}));
        const preview = await previewCorrection("e1", {ChallengeID: ID, Kind: "withdraw", Mode: "keep"});
        expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/api/events/e1/manage/question-corrections/preview");
        expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({ChallengeID: ID, Kind: "withdraw", Mode: "keep"});
        expect(preview).toMatchObject({Fingerprint: "f", Teams: [], AttemptsJudged: 0});
        fetchMock.mockResolvedValueOnce(reply({ID, Preview: {Fingerprint: "f"}}));
        await applyCorrection("e1", {ChallengeID: ID, Kind: "withdraw", Mode: "keep", Reason: "r", Fingerprint: "f"});
        expect(fetchMock.mock.calls[1][0]).toBe("https://api.test/api/events/e1/manage/question-corrections");
        fetchMock.mockResolvedValueOnce(reply(null));
        expect(await listCorrections("e1", ID)).toEqual([]);
        expect(fetchMock.mock.calls[2][0]).toBe(`https://api.test/api/events/e1/manage/question-corrections?challengeID=${ID}`);
    });
});
