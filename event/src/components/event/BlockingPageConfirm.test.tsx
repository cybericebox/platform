// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({confirm: vi.fn(), push: vi.fn(), participant: null as unknown, preview: false, fetch: vi.fn()}));
vi.mock("./ParticipantShell", () => ({useParticipantContext: () => mocks.participant}));
vi.mock("./ParticipantPreview", () => ({useParticipantPreview: () => ({active: mocks.preview})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("next/navigation", () => ({useRouter: () => ({push: mocks.push})}));
vi.mock("./useAfterAgreement", () => ({useAfterAgreement: (_event: string, _slug: string, agreed: boolean) => agreed ? {href: "/challenges", label: "Відкрити завдання"} : null}));
vi.mock("@/api/pageConfirm", () => ({confirmPage: (...args: unknown[]) => mocks.confirm(...args)}));

const {BlockingPageConfirm, PageConfirmGate} = await import("./BlockingPageConfirm");

afterEach(() => { cleanup(); mocks.confirm.mockReset(); mocks.push.mockReset(); mocks.fetch.mockReset(); mocks.participant = null; mocks.preview = false; vi.unstubAllGlobals(); });
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><BlockingPageConfirm eventID="e1" slug="rules" /></QueryClientProvider>);

describe("BlockingPageConfirm", () => {
    it("confirms the page, stays on it and offers the way to the tasks", async () => {
        mocks.confirm.mockResolvedValue(undefined);
        mount();
        fireEvent.click(screen.getByRole("button", {name: "Погоджуюсь"}));
        await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith("e1", "rules"));
        expect((await screen.findByRole("link", {name: "Відкрити завдання"})).getAttribute("href")).toBe("/challenges");
        expect(screen.getByRole("button", {name: "Погоджено"}).getAttribute("aria-disabled")).toBe("true");
        expect(mocks.push).not.toHaveBeenCalled();
    });
    it("shows an agreed person the grey button with the organiser's words, which does nothing", () => {
        render(<QueryClientProvider client={new QueryClient()}><BlockingPageConfirm eventID="e1" slug="rules" agreedAt="2026-12-29T10:00:00Z" agreedLabel="Прийнято" /></QueryClientProvider>);
        const button = screen.getByRole("button", {name: "Прийнято"});
        expect(button.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(button);
        expect(mocks.confirm).not.toHaveBeenCalled();
    });
    it("stays on the page when the confirmation fails", async () => {
        mocks.confirm.mockRejectedValue(new Error("x"));
        mount();
        fireEvent.click(screen.getByRole("button", {name: "Погоджуюсь"}));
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
        expect(await screen.findByRole("button", {name: "Погоджуюсь"})).toBeTruthy();
        expect(mocks.fetch.mock.calls[0][0]).toBe("https://api.test/api/events/e1/content/pages/rules");
        expect((mocks.fetch.mock.calls[0][1] as RequestInit).credentials).toBe("include");
    });
    it("shows the agreed state to who has agreed", async () => {
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null};
        mocks.fetch.mockResolvedValue(reply({AwaitsConfirmation: false, AgreedAt: "2026-12-29T10:00:00Z"}));
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        expect((await screen.findByRole("button", {name: "Погоджено"})).getAttribute("aria-disabled")).toBe("true");
    });
    it("shows no button when the page waits for nobody", async () => {
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null};
        mocks.fetch.mockResolvedValue(reply({AwaitsConfirmation: false}));
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
        expect(screen.queryByRole("button", {name: "Погоджуюсь"})).toBeNull();
    });
    it("sends no request for a guest, and none in a preview", async () => {
        vi.stubGlobal("fetch", mocks.fetch);
        gate();
        cleanup();
        mocks.participant = {event: {}, participantInfo: {}, ownTeam: null}; mocks.preview = true;
        gate();
        await new Promise(resolve => setTimeout(resolve, 50));
        // The demonstration reads the event's pages for its own gates: the person's agreement is never asked.
        expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("/content/pages/"))).toBe(false);
        expect(screen.queryByRole("button", {name: "Погоджуюсь"})).toBeNull();
    });
});
