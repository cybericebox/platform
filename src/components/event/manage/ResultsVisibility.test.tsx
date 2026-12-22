// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ResultsSettings} from "@/api/manageResults";

const api = vi.hoisted(() => ({put: vi.fn()}));
vi.mock("@/api/manageResults", async original => ({...(await original() as object), putResultsSettings: api.put}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import {ResultsVisibilityChoices} from "./ResultsVisibility";

afterEach(() => {cleanup(); api.put.mockReset();});

const EVENT = "3f1c2d4e-0000-4000-8000-000000000001";
const settings = {ScoreboardVisibility: 1, FreezeEnabled: false, FreezeMinutes: 60, FreezeEndMode: "at_finish", FreezeBannerText: "", FreezeBannerLevel: "warning", LiveFreeze: true, ChartEnabled: true, ChartTeams: 10, RowsLimit: null, OpenedAt: null,
    Freeze: {Enabled: false, FrozenAt: null, FinishAt: null, OpenedAt: null, Active: false, Applied: false, BannerText: "", BannerLevel: "warning"},
    SolvesVisibility: "names", ShowOwnPoints: true, ResultsDetail: "full", TeamDetail: "normal"} as ResultsSettings;

function mount() {
    const client = new QueryClient();
    client.setQueryData(["event-management-results-settings", EVENT], settings);
    const view = render(<QueryClientProvider client={client}><Probe client={client} /></QueryClientProvider>);
    return {client, view};
}
import {useQuery} from "@tanstack/react-query";
function Probe({client}: {client: QueryClient}) {
    const data = useQuery<ResultsSettings>({queryKey: ["event-management-results-settings", EVENT], queryFn: () => Promise.resolve(settings), initialData: client.getQueryData<ResultsSettings>(["event-management-results-settings", EVENT]), staleTime: Infinity});
    return <ResultsVisibilityChoices eventID={EVENT} settings={data.data!} disabled={false} />;
}

describe("what participants see", () => {
    it("asks four short questions and shows the saved choices", () => {
        mount();
        expect(screen.getAllByRole("radio").length).toBe(10);
        expect((screen.getByRole("radio", {name: /Хто розв.язав і коли/}) as HTMLInputElement).checked).toBe(true);
        expect((screen.getByRole("radio", {name: /Остання відповідь і спроби/}) as HTMLInputElement).checked).toBe(true);
    });

    it("shows the choice before the server answers, sends only that choice with the required fields, and never waits", async () => {
        let finish!: (value: unknown) => void;
        api.put.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
        mount();
        fireEvent.click(screen.getByRole("radio", {name: /Лише скільки команд/}));
        await waitFor(() => expect((screen.getByRole("radio", {name: /Лише скільки команд/}) as HTMLInputElement).checked).toBe(true));
        // A save is pending, yet every control stays enabled, the same one too.
        expect(screen.getAllByRole("radio").every(radio => !(radio as HTMLInputElement).disabled)).toBe(true);
        fireEvent.click(screen.getByRole("radio", {name: /Лише місце, команда і сума/}));
        await waitFor(() => expect((screen.getByRole("radio", {name: /Лише місце, команда і сума/}) as HTMLInputElement).checked).toBe(true));
        await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
        const [, body] = api.put.mock.calls[0];
        expect(body.SolvesVisibility).toBe("count");
        expect(body).not.toHaveProperty("TeamDetail");
        expect(body.ScoreboardVisibility).toBe(1);
        await act(async () => {finish({...settings, SolvesVisibility: "count"});});
        // The second choice is sent after the first one, not together with it.
        await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
        expect(api.put.mock.calls[1][1].ResultsDetail).toBe("totals");
    });

    it("brings the saved state back when a save fails", async () => {
        api.put.mockRejectedValue(new Error("no"));
        const {client} = mount();
        fireEvent.click(screen.getByRole("radio", {name: /Ані суми, ані місця/}));
        await waitFor(() => expect(api.put).toHaveBeenCalled());
        // The failed save is followed by a read of the saved state: the choice is not left on the screen as if it were saved.
        await waitFor(() => expect((screen.getByRole("radio", {name: /Власна сума й місце видно завжди/}) as HTMLInputElement).checked).toBe(true));
        expect(client.getQueryData<ResultsSettings>(["event-management-results-settings", EVENT])?.ShowOwnPoints).toBe(true);
    });
});
