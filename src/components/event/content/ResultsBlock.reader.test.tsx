// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {defaultLiveLayout} from "@/api/manageLive";
import {ParticipantContext, type ParticipantContextValue} from "../ParticipantShell";
import {liveSampleResults} from "../live/liveSample";
import {ResultsBlock} from "./ResultsBlock";

// The board as the API answers it: view=live is for the staff, everyone else reads without it.
const api = vi.hoisted(() => ({results: vi.fn()}));
vi.mock("@/api/manageLive", async importOriginal => ({...await importOriginal<object>(),
    getResultsBlockScreen: async () => answer(), getResultsPageScreen: async () => answer()}));
vi.mock("@/api/manageResults", async importOriginal => ({...await importOriginal<object>(), getManageResults: api.results, resultsLiveURL: () => null}));
vi.mock("@/utils/eventStream", () => ({useEventStream: () => "live"}));
vi.mock("../live/LiveCanvas", () => ({LiveCanvas: ({results}: {results?: unknown}) => <div data-testid="table" data-results={String(!!results)} />}));

function answer() {
    return {Event: {EventID: "e", Name: "Захід", StartTime: new Date(Date.now() - 3600_000).toISOString(), FinishTime: null, Theme: {Brand: "#211A52"}}, Layout: defaultLiveLayout(), Stages: []};
}

afterEach(() => {cleanup(); vi.clearAllMocks();});

describe("ResultsBlock for a reader who is not staff", () => {
    const participant = {ownTeam: {ID: "team"}} as unknown as ParticipantContextValue;
    it.each([["a guest", null], ["a participant", participant]])("gives %s the table, on a page and built in", async (_, context) => {
        api.results.mockImplementation(async (_id: string, view: string) => {
            if (view === "live") throw new Error("403");
            return {...liveSampleResults(Date.now()), Scene: "running"};
        });
        for (const block of [true, false]) {
            render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
                <ParticipantContext.Provider value={context}>{block ? <ResultsBlock eventID="e" page="final" blockID="res" /> : <ResultsBlock eventID="e" builtin />}</ParticipantContext.Provider>
            </QueryClientProvider>);
            await vi.waitFor(() => expect(screen.getByTestId("table").dataset.results).toBe("true"));
            expect(api.results).toHaveBeenLastCalledWith("e", "page", block ? {page: "final", block: "res"} : undefined);
            cleanup();
        }
    });
});
