import {afterEach, describe, expect, it, vi} from "vitest";
import {unpublishManageLanding} from "./manage";
import {deleteLiveScreen} from "./manageLive";
import {resetPreviewRuns} from "./participantPreview";

vi.mock("@/utils/origins", async original => ({...(await original() as object), requireApiOrigin: () => "https://api.test"}));

// The server answers a write that has nothing to return with 200 and «Data»: null (or none at all).
const answer = (body: object) => new Response(JSON.stringify({Status: {Code: 10000, Message: "Success"}, ...body}), {status: 200});

describe("a write answered without data", () => {
    const real = globalThis.fetch;
    afterEach(() => {globalThis.fetch = real;});

    it.each([
        ["the main page is hidden", () => unpublishManageLanding("e1")],
        ["a live screen is removed", () => deleteLiveScreen("e1", "s1")],
        ["the preview is reset", () => resetPreviewRuns("e1")],
    ])("counts as done: %s", async (_name, call) => {
        for (const body of [{Data: null}, {}]) {
            globalThis.fetch = vi.fn(async () => answer(body)) as typeof fetch;
            await expect(call()).resolves.toBeUndefined();
        }
    });
});
