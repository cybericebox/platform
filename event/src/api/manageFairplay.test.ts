import {afterEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", () => ({requireApiOrigin: () => "https://api.test"}));
const {getCasesPage, getCaseReports} = await import("./manageFairplay");

const answer = (data: unknown) => vi.fn().mockResolvedValue({ok: true, json: async () => ({Data: data})});
afterEach(() => vi.unstubAllGlobals());

describe("the lists of fair play", () => {
    it("asks for one page in the server's words and reads its total", async () => {
        const fetch = answer({Items: null, Total: 130, Page: 3, PageSize: 50});
        vi.stubGlobal("fetch", fetch);
        expect(await getCasesPage("e1", {page: 3, pageSize: 50, search: "Альфа", sortBy: "facts", sortDir: "desc", status: ["open", "decided"], rule: ["manual"]})).toEqual({Items: [], Total: 130});
        const url = new URL(fetch.mock.calls[0][0]);
        expect(url.pathname).toBe("/api/events/e1/manage/fairplay/cases");
        expect([...url.searchParams]).toEqual([["page", "3"], ["pageSize", "50"], ["search", "Альфа"], ["sortBy", "facts"], ["sortDir", "desc"], ["status", "open"], ["status", "decided"], ["rule", "manual"]]);
    });
    it("asks for the reports of one case", async () => {
        const fetch = answer(null);
        vi.stubGlobal("fetch", fetch);
        expect(await getCaseReports("e1", "c1")).toEqual([]);
        expect(new URL(fetch.mock.calls[0][0]).searchParams.get("openedCaseId")).toBe("c1");
    });
});
