// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const state = vi.hoisted(() => ({participation: 0 as 0 | 1, status: "published"}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e", Name: "Event", LogoURL: null}, canManage: true})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
vi.mock("@/api/manage", async original => ({...await original() as object,
    getManageConfig: async () => ({Participation: state.participation, Registration: 1, ScoreboardVisibility: 2, ParticipantsVisibility: 1, PreviewDescription: "", PreviewPicture: "",
        MaxTeamSize: 4, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: false, AllowPseudonyms: false, ShowDifficulty: true, ShowTags: false, HintChargeMode: "reward",
        MaxFlagAttempts: null, TaskRevealMode: "all_ready", Theme: {Brand: "#211A52", Accent: "", Version: 1}}),
    getManageLifecycle: async () => ({Configured: true, Status: state.status}),
}));
const {default: Page} = await import("./page");
afterEach(cleanup);

function renderPage() {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Page /></QueryClientProvider>);
}

it("states the published lock as a neutral fact and hides Save when nothing can change", async () => {
    state.participation = 0; state.status = "published";
    renderPage();
    await screen.findByText("Захід опубліковано: хто змагається, вже не змінити.");
    expect(screen.queryByText("Після публікації змінити можна лише розмір команди")).toBeNull();
    expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
});

it("keeps the team size editable after publication and says what is locked", async () => {
    state.participation = 1; state.status = "published";
    renderPage();
    await screen.findByText("Після публікації змінити можна лише розмір команди.");
    expect((screen.getByRole("spinbutton", {name: /^Максимум/}) as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole("button", {name: "Зберегти"})).toBeTruthy();
});

it("tells the size in words once the event has started", async () => {
    state.participation = 1; state.status = "started";
    renderPage();
    await screen.findByText("Захід почався: формат і розмір команди вже не змінити.");
    expect(screen.getByText("2–4 учасники в команді")).toBeTruthy();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
});

it("warns before publication", async () => {
    state.participation = 0; state.status = "not_published";
    renderPage();
    const note = (await screen.findByText("Після публікації змінити можна лише розмір команди")).closest("[role=note]")!;
    expect(note).toBeTruthy();
    expect(screen.queryByText("Захід опубліковано: хто змагається, вже не змінити.")).toBeNull();
    expect(screen.getByRole("button", {name: "Зберегти"})).toBeTruthy();
});
