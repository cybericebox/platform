// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("../ParticipantPreview", () => ({useParticipantPreview: () => ({active: false, state: null})}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => null}));
vi.mock("next/navigation", () => ({useRouter: () => ({push: vi.fn()})}));
vi.mock("@/utils/origins", async original => ({...await original<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("./ContentBlocks", () => ({ContentBlocks: ({title}: {title: string}) => <p>{title}</p>}));
const {ClientContentPage} = await import("./ClientContentPage");

const reply = (extra: Record<string, unknown>) => new Response(JSON.stringify({Data: {Page: {Slug: "rules", Title: "Rules", Document: {blocks: []}}, Variables: {}, ...extra}}), {status: 200, headers: {"Content-Type": "application/json"}});
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => { cleanup(); fetchMock.mockReset(); vi.unstubAllGlobals(); });
const view = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ClientContentPage publicEventID="e1" slug="rules" /></QueryClientProvider>);

it("shows the confirm button when the page itself says it waits for this person, with no other request", async () => {
    fetchMock.mockResolvedValue(reply({AwaitsConfirmation: true}));
    view();
    expect(await screen.findByRole("button", {name: "Підтверджую"})).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("shows no button on a page that waits for nobody", async () => {
    fetchMock.mockResolvedValue(reply({}));
    view();
    await screen.findByText("Rules");
    expect(screen.queryByRole("button", {name: "Підтверджую"})).toBeNull();
});
