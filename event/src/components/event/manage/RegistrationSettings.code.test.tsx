// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const server = vi.hoisted(() => ({venue: "onsite", participation: 0, registration: 2, status: "published", configured: true, config: vi.fn(), code: vi.fn()}));
const config = () => ({EventID: "e1", Participation: server.participation, Registration: server.registration, ScoreboardVisibility: 2, ParticipantsVisibility: 1, PreviewDescription: "", PreviewPicture: "", Venue: server.venue,
    MaxTeamSize: 4, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: false, AllowPseudonyms: false, ShowDifficulty: true, ShowTags: false, HintChargeMode: "reward", MaxFlagAttempts: null, TaskRevealMode: "all_ready"});
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Participation: 0}, canManage: true})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
vi.mock("next/link", () => ({default: ({children}: {children: React.ReactNode}) => <a>{children}</a>}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));
vi.mock("@/api/entryCode", () => ({getManageSignInCode: async () => false, putManageSignInCode: async (_: string, enabled: boolean) => server.code(enabled)}));
vi.mock("@/api/manageParticipantForm", async original => ({...await original() as object, getManageParticipantForm: async () => null}));
vi.mock("@/api/manage", async original => ({...await original() as object,
    getManageConfig: async () => config(),
    getManageLifecycle: async () => ({Configured: server.configured, Status: server.status, JoinPolicy: 1, PublishAt: null, StartAt: null, FinishAt: null, WithdrawAt: null}),
    putManageConfig: async (...args: unknown[]) => server.config(...args),
}));

const {RegistrationSettings} = await import("./RegistrationSettings");
const show = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><RegistrationSettings /></QueryClientProvider>);

afterEach(() => {cleanup(); vi.clearAllMocks(); Object.assign(server, {venue: "onsite", participation: 0, registration: 2, status: "published", configured: true});});

it("saves the sign-in by code with the form, not at once", async () => {
    show();
    fireEvent.click(await screen.findByRole("switch", {name: "Вхід за кодом"}));
    expect(server.code).not.toHaveBeenCalled();
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(server.code).toHaveBeenCalledWith(true));
    expect(server.config).not.toHaveBeenCalled();
});

it("has no sign-in by code on an online event", async () => {
    server.venue = "online";
    show();
    await screen.findByRole("switch", {name: "Псевдоніми"});
    expect(screen.queryByRole("switch", {name: "Вхід за кодом"})).toBeNull();
});

it("offers no period for a closed registration, and draws no preview", async () => {
    show();
    fireEvent.click(await screen.findByRole("radio", {name: /^Закрита/}));
    expect(screen.queryByText("Так бачить учасник")).toBeNull();
    expect(screen.queryByRole("radio", {name: /^До початку/})).toBeNull();
});

it("keeps the period and the team limit in the chosen tile only, the limit in team events only", async () => {
    server.participation = 1; server.registration = 1;
    show();
    const chosen = await screen.findByRole("radio", {name: "За схваленням"});
    expect(chosen.closest(".event-tile")!.querySelector("#max-teams")).not.toBeNull();
    expect(document.querySelectorAll(".event-tile__more > *")).toHaveLength(1);
    cleanup();
    server.participation = 0;
    show();
    await screen.findByRole("radio", {name: /^До початку/});
    expect(document.getElementById("max-teams")).toBeNull();
});

it("has the sign-in by code on a hybrid event", async () => {
    server.venue = "hybrid";
    show();
    expect(await screen.findByRole("switch", {name: "Вхід за кодом"})).toBeTruthy();
});

it("says where the period comes from while the event has no time yet", async () => {
    server.configured = false;
    show();
    expect((await screen.findByRole("radio", {name: /^До початку/}) as HTMLButtonElement).closest(".registration-join")!.textContent).toContain("Період можна змінити");
});

it("is read only after the end: the note, nothing to choose, no save", async () => {
    server.status = "finished"; server.participation = 1;
    show();
    expect((await screen.findByRole("note")).textContent).toContain("Захід завершено");
    for (const radio of screen.getAllByRole("radio", {name: /^(Відкрита|За схваленням|Закрита)$/})) expect((radio as HTMLInputElement).disabled).toBe(true);
    expect((document.getElementById("max-teams") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
});

it("brings the styles of its note and hint itself, not from a page visited before", () => {
    const source = readFileSync(join(__dirname, "RegistrationSettings.tsx"), "utf8");
    expect(source).toContain('import "@/components/event/manage/splitPage.css"');
    const css = readFileSync(join(__dirname, "splitPage.css"), "utf8");
    expect(css).toContain(".event-choices__note{display:flex");
    expect(css).toContain(".event-split__muted{");
});
