import {describe, expect, it, vi} from "vitest";
import Page from "./page";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({redirect}));

describe("/team", () => {
    it("is sent on by the server to the team tab, keeping the invitation code", async () => {
        await Page({searchParams: Promise.resolve({join: "CODE 1"})});
        expect(redirect).toHaveBeenCalledWith("/participation?join=CODE+1&tab=team");
    });
});
