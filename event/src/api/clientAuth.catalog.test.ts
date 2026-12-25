import {afterEach, expect, it, vi} from "vitest";
import {getCatalogAccess} from "@/api/clientAuth";

afterEach(() => vi.unstubAllGlobals());

it("opens the catalog for a person whose only right is a granted module", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({Status: {Code: 10000}, Data: {IsAdmin: false, Events: [], HasModuleGrants: true}}))));
    expect(await getCatalogAccess()).toBe(true);
});
