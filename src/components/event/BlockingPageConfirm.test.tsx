// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({confirm: vi.fn(), push: vi.fn(), participant: null as unknown, preview: false, fetch: vi.fn()}));
vi.mock("./ParticipantShell", () => ({useParticipantContext: () => mocks.participant}));
vi.mock("./ParticipantPreview", () => ({useParticipantPreview: () => ({active: mocks.preview})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("next/navigation", () => ({useRouter: () => ({push: mocks.push})}));
vi.mock("@/api/pageConfirm", () => ({confirmPage: (...args: unknown[]) => mocks.confirm(...args)}));

const {BlockingPageConfirm, PageConfirmGate} = await import("./BlockingPageConfirm");

afterEach(() => { cleanup(); mocks.confirm.mockReset(); mocks.push.mockReset(); mocks.fetch.mockReset(); mocks.participant = null; mocks.preview = false; vi.unstubAllGlobals(); });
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

describe("PageConfirmGate (a public page)", () => {
    const reply = (extra: Record<string, unknown>) => new Response(JSON.stringify({Data: {Page: {Slug: "rules", Title: "Rules"}, ...extra}}), {status: 200, headers: {"Content-Type": "application/json"}});
    const gate = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><PageConfirmGate eventID="e1" slug="rules" /></QueryClientProvider>);
    it("asks the page for a signed-in participant and shows the button when it waits for this person", async () => {
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null};
        mocks.fetch.mockResolvedValue(reply({AwaitsConfirmation: true}));
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        expect(await screen.findByRole("button", {name: "Підтверджую"})).toBeTruthy();
        expect(mocks.fetch.mock.calls[0][0]).toBe("https://api.test/api/events/e1/content/pages/rules");
        expect((mocks.fetch.mock.calls[0][1] as RequestInit).credentials).toBe("include");
    });
    it("shows no button when the page waits for nobody", async () => {
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null};
        mocks.fetch.mockResolvedValue(reply({AwaitsConfirmation: false}));
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
        expect(screen.queryByRole("button", {name: "Підтверджую"})).toBeNull();
    });
    it("sends no request for a guest, and none in a preview", async () => {
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        cleanup();
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null}; mocks.preview = true;
        gate();
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(mocks.fetch).not.toHaveBeenCalled();
        expect(screen.queryByRole("button", {name: "Підтверджую"})).toBeNull();
    });
});
