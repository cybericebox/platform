// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({confirm: vi.fn(), push: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => ({push: mocks.push})}));
vi.mock("@/api/pageConfirm", () => ({confirmPage: (...args: unknown[]) => mocks.confirm(...args)}));

const {BlockingPageConfirm} = await import("./BlockingPageConfirm");

afterEach(() => { cleanup(); mocks.confirm.mockReset(); mocks.push.mockReset(); });
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><BlockingPageConfirm eventID="e1" slug="rules" /></QueryClientProvider>);

describe("BlockingPageConfirm", () => {
    it("confirms the page and goes back to the tasks", async () => {
        mocks.confirm.mockResolvedValue(undefined);
        mount();
        fireEvent.click(screen.getByRole("button", {name: "Підтверджую"}));
        await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith("e1", "rules"));
        await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/challenges"));
    });
    it("stays on the page when the confirmation fails", async () => {
        mocks.confirm.mockRejectedValue(new Error("x"));
        mount();
        fireEvent.click(screen.getByRole("button", {name: "Підтверджую"}));
        await waitFor(() => expect(mocks.confirm).toHaveBeenCalled());
        expect(mocks.push).not.toHaveBeenCalled();
    });
});
