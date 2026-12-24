// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {defaultLiveLayout, type LiveScreenByLink} from "@/api/manageLive";
import {ManageApiError} from "@/api/manage";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {t} from "@/i18n/t";
import {liveSampleResults} from "@/components/event/live/liveSample";

const api = vi.hoisted(() => ({screen: vi.fn(), builtin: vi.fn(), useResults: vi.fn()}));
vi.mock("@/api/manageLive", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLive")>(), getResultsBlockScreen: api.screen, getResultsPageScreen: api.builtin}));
vi.mock("@/components/event/live/useLiveResults", () => ({useLiveResults: api.useResults}));
vi.mock("@/components/event/live/LiveCanvas", () => ({LiveCanvas: ({layout, stack, results}: {layout: {brand?: {background?: string}}; stack?: boolean; results?: unknown}) => <div data-testid="canvas" data-stack={String(!!stack)} data-results={String(!!results)} data-bg={layout.brand?.background ?? ""} />}));
import {ResultsBlock} from "./ResultsBlock";

afterEach(() => {cleanup(); vi.clearAllMocks();});

const event = {
    EventID: "e", Name: "Захід", StartTime: new Date(Date.now() - 3600_000).toISOString(), FinishTime: new Date(Date.now() + 3600_000).toISOString(),
    Participation: 1, LogoURL: "", Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1},
} as unknown as PublicEventInfo;

function mount(props: {page?: string; preview?: boolean} = {page: "results"}) {
    const client = new QueryClient();
    return render(<QueryClientProvider client={client}><ResultsBlock eventID="e" blockID="res" {...props} /></QueryClientProvider>);
}

describe("ResultsBlock", () => {
    it("draws the screen of the block with its brand and reads results through the block", async () => {
        const answer: LiveScreenByLink = {Event: event, Layout: {...defaultLiveLayout(), brand: {background: "#102030"}}, Screen: {ID: "s", Name: "Main"}, Stages: []};
        api.screen.mockResolvedValue(answer);
        api.useResults.mockReturnValue({results: {data: liveSampleResults(Date.now()), isError: false}, stream: "open"});
        mount();
        const canvas = await screen.findByTestId("canvas");
        expect(canvas.dataset.bg).toBe("#102030");
        expect(api.screen).toHaveBeenCalledWith("e", {page: "results", block: "res"});
        expect(api.useResults).toHaveBeenLastCalledWith("e", true, expect.objectContaining({block: {page: "results", block: "res"}, reader: true}));
        expect(JSON.stringify(answer)).not.toContain("Token");
    });

    it("shows loading, not an empty board, while the data is cut for another state of the event", async () => {
        const answer: LiveScreenByLink = {Event: event, Layout: defaultLiveLayout(), Screen: {ID: "s", Name: "Main"}, Stages: []};
        api.screen.mockResolvedValue(answer);
        api.useResults.mockReturnValue({results: {data: {...liveSampleResults(Date.now()), Scene: "before"}, isError: false}, stream: "open"});
        mount();
        expect((await screen.findByTestId("canvas")).dataset.results).toBe("false");
        api.useResults.mockReturnValue({results: {data: {...liveSampleResults(Date.now()), Scene: "running"}, isError: false}, stream: "open"});
        cleanup();
        mount();
        expect((await screen.findByTestId("canvas")).dataset.results).toBe("true");
    });

    it("says nothing is shown when the page or the results are closed", async () => {
        api.screen.mockRejectedValue(new ManageApiError(404));
        api.useResults.mockReturnValue({results: {data: undefined, isError: false}, stream: "connecting"});
        mount();
        await waitFor(() => expect(screen.getByText(t("content.results.closed"))).toBeTruthy());
        expect(screen.queryByTestId("canvas")).toBeNull();
    });

    it("says the same calm line when the table itself is 404 before the results are opened", async () => {
        api.screen.mockResolvedValue({Event: event, Layout: defaultLiveLayout(), Screen: {ID: "s", Name: "Main"}, Stages: []});
        api.useResults.mockReturnValue({results: {data: undefined, isError: true, error: new ManageApiError(404, 31111)}, stream: "connecting"});
        mount();
        await waitFor(() => expect(screen.getByText(t("content.results.closed"))).toBeTruthy());
        expect(screen.queryByRole("button", {name: /ще раз|Retry/i})).toBeNull();
    });

    it("draws the built-in page without a page or a block", async () => {
        api.builtin.mockResolvedValue({Event: event, Layout: defaultLiveLayout(), Stages: []});
        api.useResults.mockReturnValue({results: {data: liveSampleResults(Date.now()), isError: false}, stream: "open"});
        render(<QueryClientProvider client={new QueryClient()}><ResultsBlock eventID="e" builtin /></QueryClientProvider>);
        expect(await screen.findByTestId("canvas")).toBeTruthy();
        expect(api.builtin).toHaveBeenCalledWith("e");
        expect(api.screen).not.toHaveBeenCalled();
        expect(api.useResults).toHaveBeenLastCalledWith("e", true, expect.objectContaining({block: undefined, reader: true}));
    });

    it("does not fetch in the editor preview", () => {
        api.useResults.mockReturnValue({results: {data: undefined, isError: false}, stream: "connecting"});
        mount({page: "results", preview: true});
        expect(screen.getByText(t("content.results.preview"))).toBeTruthy();
        expect(api.screen).not.toHaveBeenCalled();
    });
});
