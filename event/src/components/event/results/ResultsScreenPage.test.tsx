// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {t} from "@/i18n/t";
import {ResultsScreenPage} from "./ResultsScreenPage";

const state = vi.hoisted(() => ({event: null as unknown, participant: null as unknown, user: null as unknown, staff: false, replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => ({replace: state.replace})}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => state.user}));
vi.mock("../GuestShell", () => ({useGuestEvent: () => state.event}));
vi.mock("../ParticipantShell", () => ({useParticipantContext: () => state.participant}));
vi.mock("../useStaffAccess", () => ({useStaffAccess: () => ({staff: state.staff, pending: false})}));
vi.mock("../ParticipantPreview", () => ({useParticipantPreview: () => ({active: false}), previewResultsAvailability: vi.fn()}));
vi.mock("../signin/SignInGate", () => ({SignInPrompt: () => <p>sign-in</p>}));
vi.mock("../content/ResultsBlock", () => ({ResultsBlock: ({builtin, head}: {builtin?: boolean; head?: (mark: null) => React.ReactNode}) => <>{head?.(null)}<div data-testid="table" data-builtin={String(!!builtin)} /></>}));

const event = (extra: object = {}) => ({EventID: "e", Name: "Захід", Status: 2, CanViewResults: true, ResultsAvailability: "available", ResultsPage: "", ResultsPageOwn: false, ...extra});

afterEach(() => {cleanup(); vi.clearAllMocks(); Object.assign(state, {event: null, participant: null, user: null, staff: false});});

function mount(next: Partial<typeof state>) {
    Object.assign(state, next);
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ResultsScreenPage /></QueryClientProvider>);
}

const unavailable = () => screen.findByText(t("results.page.unavailable"));

describe("ResultsScreenPage", () => {
    it("shows a guest the built-in table", async () => {
        mount({event: event()});
        expect((await screen.findByTestId("table")).dataset.builtin).toBe("true");
        expect(screen.getByRole("heading", {name: t("nav.results")})).toBeTruthy();
    });

    it("leads to the own page", async () => {
        mount({event: event({ResultsPage: "final", ResultsPageOwn: true})});
        await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/final"));
        expect(screen.queryByTestId("table")).toBeNull();
    });

    it("sends a guest to the sign-in for results of participants", async () => {
        mount({event: event({CanViewResults: false, ResultsAvailability: "participants_only"})});
        expect(await screen.findByText("sign-in")).toBeTruthy();
        expect(screen.queryByTestId("table")).toBeNull();
    });

    it.each([["hidden", 2], ["not_started", 1]])("has no table when %s", async (availability, status) => {
        mount({event: event({CanViewResults: false, ResultsAvailability: availability, Status: status})});
        expect(await unavailable()).toBeTruthy();
        expect(screen.queryByTestId("table")).toBeNull();
    });

    it("tells the staff when participants do not see the table, with the way to the setting", async () => {
        mount({event: event({CanViewResults: false, ResultsAvailability: "hidden"}), user: {ID: "u"}, staff: true});
        expect(await screen.findByText(t("results.page.hidden"))).toBeTruthy();
        expect(screen.getByRole("link", {name: t("results.page.visibility")}).getAttribute("href")).toBe("/manage/results/visibility");
    });

    it("answers by the participant's own info", async () => {
        mount({
            event: event({CanViewResults: false, ResultsAvailability: "participants_only"}), user: {ID: "u"},
            participant: {participantInfo: {CanViewResults: true, ResultsAvailability: "available", ResultsPage: "", ResultsPageOwn: false}},
        });
        expect(await screen.findByTestId("table")).toBeTruthy();
    });

    it("sends the staff of a closed own page to the panel", async () => {
        mount({event: event({ResultsPageOwn: true}), user: {ID: "u"}, staff: true});
        await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/manage/results/table"));
    });
});
