import {afterEach, describe, expect, it, vi} from "vitest";

vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
const {getFormDeliveriesPage} = await import("./manageRequirements");

afterEach(() => vi.unstubAllGlobals());

describe("a page of the deliveries", () => {
    it("reads the cursor of the next page from X-Next-Cursor and sends it back as it came", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response(JSON.stringify({Data: []}), {status: 200, headers: {"X-Next-Cursor": "a b/c="}}))
            .mockResolvedValueOnce(new Response(JSON.stringify({Data: null}), {status: 200}));
        vi.stubGlobal("fetch", fetchMock);
        const first = await getFormDeliveriesPage("e1", "f1");
        expect(first).toEqual({rows: [], next: "a b/c="});
        expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/api/events/e1/manage/forms/f1/deliveries");
        const last = await getFormDeliveriesPage("e1", "f1", first.next ?? undefined);
        expect(fetchMock.mock.calls[1][0]).toBe("https://api.test/api/events/e1/manage/forms/f1/deliveries?cursor=a%20b%2Fc%3D");
        expect(last).toEqual({rows: [], next: null});
    });
});
