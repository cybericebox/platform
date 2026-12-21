// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({path: "/rules", board: vi.fn(), confirm: vi.fn(), push: vi.fn()}));
vi.mock("next/navigation", () => ({usePathname: () => mocks.path, useRouter: () => ({push: mocks.push})}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnBoard: () => mocks.board()}));
vi.mock("@/api/pageConfirm", () => ({confirmPage: (...args: unknown[]) => mocks.confirm(...args)}));

const {BlockingPageConfirm} = await import("./BlockingPageConfirm");

afterEach(() => { cleanup(); Object.values(mocks).forEach(mock => typeof mock === "function" && "mockReset" in mock && mock.mockReset()); mocks.path = "/rules"; });
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><BlockingPageConfirm eventID="e1" /></QueryClientProvider>);
const item = (over: Record<string, unknown> = {}) => ({Kind: "page", ID: "1", Slug: "rules", Title: "Rules", Blocks: ["challenge.view"], ...over});

describe("BlockingPageConfirm", () => {
    it("confirms the page that waits for this person and goes back to the tasks", async () => {
        mocks.board.mockResolvedValue({Blocking: [item()]});
        mocks.confirm.mockResolvedValue(undefined);
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Підтверджую"}));
        await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith("e1", "rules"));
        await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/challenges"));
    });
    it("is silent on a page that blocks nobody, on another page and on a reserved address", async () => {
        mocks.board.mockResolvedValue({Blocking: [item({Slug: "other"})]});
        mount();
        await waitFor(() => expect(mocks.board).toHaveBeenCalled());
        expect(screen.queryByRole("button", {name: "Підтверджую"})).toBeNull();
        cleanup(); mocks.board.mockClear(); mocks.path = "/challenges";
        mount();
        expect(mocks.board).not.toHaveBeenCalled();
    });
    it("stays on the page when the confirmation fails", async () => {
        mocks.board.mockResolvedValue({Blocking: [item()]});
        mocks.confirm.mockRejectedValue(new Error("x"));
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Підтверджую"}));
        await waitFor(() => expect(mocks.confirm).toHaveBeenCalled());
        expect(mocks.push).not.toHaveBeenCalled();
    });
});
