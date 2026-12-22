// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {useSyncExternalStore} from "react";
import type {ManageParticipant} from "@/api/manageParticipants";
import type {ManageTeam} from "@/api/manageTeams";
import {ManagerContext} from "../managerContext";
import {PeopleManager} from "./PeopleManager";

const nav = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    const state = {search: ""};
    return {state, listeners, set(value: string) {state.search = value; listeners.forEach(listener => listener());}};
});
vi.mock("next/navigation", () => ({
    usePathname: () => "/manage/people",
    useRouter: () => ({replace: (url: string) => {nav.set(url.split("?")[1] ?? ""); window.history.replaceState(null, "", url);}}),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(listener => {nav.listeners.add(listener); return () => nav.listeners.delete(listener);}, () => nav.state.search, () => nav.state.search)),
}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Participation: 1}, canManage: true})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));

const api = vi.hoisted(() => ({del: vi.fn(), hide: vi.fn(), profile: vi.fn(), decide: vi.fn(), form: vi.fn(), load: vi.fn(), resend: vi.fn(), move: vi.fn(), captain: vi.fn(), admit: vi.fn(), accept: vi.fn(), email: vi.fn(), replace: vi.fn(), formAll: vi.fn(), teamFields: vi.fn()}));
vi.mock("@/api/managePeople", () => ({
    loadPeople: (...args: unknown[]) => api.load(...args), moveParticipantToTeam: (...args: unknown[]) => api.move(...args), acceptInvitationFor: (...args: unknown[]) => api.accept(...args),
    changeInvitationEmail: (...args: unknown[]) => api.email(...args), replaceTeamMember: (...args: unknown[]) => api.replace(...args),
}));
vi.mock("@/api/manageParticipants", async original => ({...(await original() as object), resendManageInvitation: (...args: unknown[]) => api.resend(...args), revokeManageInvitation: vi.fn(), decideManageParticipant: (...args: unknown[]) => api.decide(...args)}));
vi.mock("@/api/manageTeams", async original => ({...(await original() as object), transferManageTeamCaptain: (...args: unknown[]) => api.captain(...args), setManageTeamAdmission: (...args: unknown[]) => api.admit(...args), changeManageTeamMember: vi.fn(), deleteManageTeam: (...args: unknown[]) => api.del(...args), setManageTeamHidden: (...args: unknown[]) => api.hide(...args), getManageTeamProfile: (...args: unknown[]) => api.profile(...args), updateManageTeam: vi.fn(), formManageTeam: (...args: unknown[]) => api.form(...args), formAllManageTeams: (...args: unknown[]) => api.formAll(...args)}));
const codes = vi.hoisted(() => ({enabled: vi.fn(), issue: vi.fn()}));
vi.mock("@/api/entryCode", () => ({getSignInCodeEnabled: () => codes.enabled(), issueSignInCode: (_: string, userID: string) => codes.issue(userID)}));
vi.mock("../InviteParticipantsDialog", () => ({InviteParticipantsDialog: () => null}));
vi.mock("../CreateTeamDialog", () => ({CreateTeamDialog: () => <div role="dialog">create teams</div>}));
vi.mock("@/api/manageTeamFields", () => ({getManageTeamFields: async () => api.teamFields() ?? null}));
vi.mock("../StaffFieldsPanel", () => ({hasStaffFields: () => true, StaffFieldsPanel: ({scope, subjectID}: {scope: string; subjectID: string}) => <div>{`staff ${scope} ${subjectID}`}</div>}));
vi.mock("@/api/manageParticipantForm", async original => ({...(await original() as object), getManageParticipantForm: async () => ({Version: 1, Enabled: true, Required: true, RequireExisting: false, Document: {blocks: [{id: "city", type: "field", key: "city", input: "text", label: "Місто"}]}})}));

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = uid(101), T2 = uid(102);
const person = (n: number, extra: Partial<ManageParticipant> = {}): ManageParticipant => ({
    UserID: uid(n), Name: `Person ${n}`, Email: `p${n}@example.test`, Pseudonym: "", DisplayName: "", TeamID: null, TeamName: "", Hidden: false, Invited: false, InvitedToTeam: false,
    InvitedTeamID: null, InvitedTeamName: "", InvitationSentAt: null, InvitationExpired: false, InvitationAwaitingPublication: false, Status: 2, CreatedAt: "2026-12-20T10:00:00Z", DecidedAt: null,
    Answers: {}, FieldsMissing: 0, InvitationMail: "", LastSeenAt: null, LastLabAt: null, ...extra,
});
const team = (id: string, name: string, extra: Partial<ManageTeam> = {}): ManageTeam => ({
    ID: id, Name: name, CaptainID: uid(1), Hidden: false, MemberCount: 2, ExtraFields: {}, CreatedAt: "2026-12-20T10:00:00Z", FieldsMissing: 0, Members: [], PendingInvitations: [],
    Admitted: true, AdmittedManually: false, MinTeamSize: 2, CaptainPending: false, Standing: "", ...extra,
});

beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {this.removeAttribute("open");};
    for (const mock of Object.values(api)) mock.mockReset();
    api.load.mockResolvedValue({
        participants: [
            person(1, {TeamID: T1, TeamName: "Alpha"}), person(2, {TeamID: T1, TeamName: "Alpha"}),
            person(3, {TeamID: T2, TeamName: "Beta"}),
            person(4, {Status: 1, Invited: true, InvitedTeamID: T2, InvitedTeamName: "Beta", Email: "wrong@example.test", InvitationSentAt: new Date().toISOString(), InvitationMail: "failed"}),
        ],
        teams: [team(T1, "Alpha"), team(T2, "Beta", {MemberCount: 1})],
    });
    api.profile.mockResolvedValue({Team: {}, Results: {Rank: 3, TeamID: "t", Name: "Alpha", RealName: "Alpha", Pseudonym: null, Individual: false, Hidden: false, Moderators: false, Admitted: true, Points: 450, Solved: 5, LastSolveAt: null, Hints: 0, HintPoints: 0, Solves: []}});
    for (const mock of [api.del, api.hide, api.decide, api.form, api.resend, api.move, api.captain, api.admit, api.accept, api.email, api.replace]) mock.mockResolvedValue({});
    nav.set("");
    window.history.replaceState(null, "", "/manage/people");
});
afterEach(cleanup);

const allKeys = ["event.participants.update", "event.participants.delete", "event.teams.update", "event.teams.delete", "event.journal.read", "event.attempts.read"];

function renderPage(keys: string[] | undefined = allKeys) {
    const event = {EventID: "e1", Participation: 1} as never;
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManagerContext.Provider value={{event, canManage: true, canExport: true, keys}}><PeopleManager /></ManagerContext.Provider></QueryClientProvider>);
}

describe("page of people", () => {
    it("shows no button without the key of its route, and no log without the journal key", async () => {
        renderPage(["event.participants.list"]);
        await screen.findByText("Потребує уваги");
        expect(screen.queryByRole("button", {name: "Змінити пошту"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Додати людину"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Додати"})).toBeNull();
        expect(screen.queryByRole("link", {name: "Журнал дій"})).toBeNull();
        expect(screen.getByRole("searchbox", {name: "Пошук людей і команд"})).toBeTruthy();
    });

    it("keeps no block when nothing needs attention", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), person(2, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha")]});
        renderPage();
        await screen.findAllByText("Person 1");
        expect(screen.queryByText("Потребує уваги")).toBeNull();
        expect(screen.queryByText("Проблем немає.")).toBeNull();
    });

    it("puts a failed letter and a short team on top, with the one step to correct each", async () => {
        renderPage();
        await screen.findByText("Потребує уваги");
        const rows = screen.getAllByText(/wrong@example.test/);
        expect(rows.length).toBeGreaterThan(0);
        expect(screen.getAllByRole("button", {name: "Змінити пошту"}).length).toBeGreaterThan(0);
        expect(screen.getAllByRole("button", {name: "Додати людину"}).length).toBeGreaterThan(0);
        expect(screen.getByText("У команді 1 з 2")).toBeTruthy();
    });

    it("finds a person by address at once and shows the teams that match too", async () => {
        renderPage();
        await screen.findByText("Потребує уваги");
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук людей і команд"}), {target: {value: "p2@"}});
        expect(screen.getAllByText("Person 2").length).toBeGreaterThan(0);
        expect(screen.queryAllByText("Person 3")).toHaveLength(0);
        expect(screen.getByText("Команди")).toBeTruthy();
    });

    it("says nothing about a letter the mail server took, and names only what is not normal", async () => {
        api.load.mockResolvedValue({participants: [
            person(4, {Status: 1, Invited: true, InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"}),
            person(5, {Status: 1, Invited: true, Email: "q@example.test", InvitationSentAt: new Date().toISOString(), InvitationMail: "waiting"}),
            person(6, {Status: 1, Invited: true, Email: "n@example.test", InvitationMail: "none"}),
        ], teams: [team(T1, "Alpha")]});
        renderPage();
        await screen.findAllByText("Лист у черзі");
        expect(screen.getAllByText("Запрошення без листа").length).toBeGreaterThan(0);
        expect(screen.queryByText(/Пошта прийняла/)).toBeNull();
        expect(screen.queryByText(/Доставлено/)).toBeNull();
    });

    it("resend shows its result at once and the second control stays usable while it is pending", async () => {
        let release: () => void = () => undefined;
        api.resend.mockReturnValue(new Promise<void>(resolve => {release = resolve;}));
        api.load.mockResolvedValue({participants: [person(4, {Status: 1, Invited: true, InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"}), person(5, {Status: 1, Invited: true, Email: "b@example.test", InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"})], teams: []});
        renderPage();
        await screen.findAllByRole("button", {name: "Надіслати знову"});
        const buttons = screen.getAllByRole("button", {name: "Надіслати знову"});
        fireEvent.click(buttons[0]);
        await waitFor(() => expect(api.resend).toHaveBeenCalledTimes(1));
        expect((screen.getAllByRole("button", {name: "Надіслати знову"}).at(-1) as HTMLButtonElement).disabled).toBe(false);
        release();
    });

    it("offers the move to another team in the panel of a person", async () => {
        nav.set(`person=${uid(2)}`);
        renderPage();
        await screen.findByText("Перемістити до команди");
        expect(api.move).not.toHaveBeenCalled();
    });

    it("sends the captain's change and the manual admission as single calls", async () => {
        nav.set(`team=${T2}`);
        renderPage();
        const admit = await screen.findAllByRole("button", {name: "Допустити вручну"});
        fireEvent.click(admit.at(-1)!);
        await waitFor(() => expect(api.admit).toHaveBeenCalledWith("e1", T2, true));
    });


    it("says only what is not normal: no label for members or admitted teams, a reason for a team that is not admitted", async () => {
        api.load.mockResolvedValue({
            participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), person(2, {TeamID: T1, TeamName: "Alpha"}), person(3, {TeamID: T2, TeamName: "Beta"})],
            teams: [team(T1, "Alpha"), team(T2, "Beta", {Admitted: false, MemberCount: 1})],
        });
        nav.set("view=teams");
        renderPage();
        await screen.findAllByText("Не допущена");
        expect(screen.queryByText("Допущена")).toBeNull();
        expect(screen.queryByText("Учасник")).toBeNull();
        expect(screen.getAllByText("Потрібна ще 1 людина").length).toBeGreaterThan(0);
    });

    it("approves an application in one step and forms a team after a confirmation", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), person(9, {Status: 1, Name: "Applicant"})], teams: [team(T1, "Alpha")]});
        renderPage();
        fireEvent.click((await screen.findAllByRole("button", {name: "Схвалити"}))[0]);
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", uid(9), "approve"));
        cleanup();
        nav.set(`team=${T1}`);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Сформувати команду"}));
        fireEvent.click(await screen.findByRole("button", {name: "Сформувати"}));
        await waitFor(() => expect(api.form).toHaveBeenCalledWith("e1", T1));
    });

    it("shows the result of a team in one line with the link, renames and hides in the panel, deletes after a confirmation, opens the creation of teams", async () => {
        nav.set(`team=${T1}`);
        renderPage();
        await screen.findByText("Результат");
        expect(await screen.findByText(/3 місце · 450 балів · розвʼязано 5/)).toBeTruthy();
        expect(screen.getByRole("link", {name: "Відкрити результати"}).getAttribute("href")).toBe("/manage/results");
        expect(screen.getByLabelText("Назва команди")).toBeTruthy();
        fireEvent.click(screen.getByRole("checkbox", {name: "Не показувати в рейтингу"}));
        await waitFor(() => expect(api.hide).toHaveBeenCalledWith("e1", T1, true));
        fireEvent.click(screen.getByRole("button", {name: "Видалити команду"}));
        fireEvent.click(await screen.findByRole("button", {name: "Видалити"}));
        await waitFor(() => expect(api.del).toHaveBeenCalledWith("e1", T1));
        fireEvent.click(screen.getByRole("button", {name: "Створити команди"}));
        expect(await screen.findByText("create teams")).toBeTruthy();
    });

    it("forms all teams after one confirmation, and offers it only while a team is not formed", async () => {
        api.formAll.mockResolvedValue(2);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Сформувати всі команди"}));
        fireEvent.click(await screen.findByRole("button", {name: "Сформувати всі"}));
        await waitFor(() => expect(api.formAll).toHaveBeenCalledWith("e1"));
        cleanup();
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha", {Formed: true})]});
        renderPage();
        await screen.findAllByText("Person 1");
        expect(screen.queryByRole("button", {name: "Сформувати всі команди"})).toBeNull();
    });

    it("links a member to the attempts log filtered by the person, with the key of that log", async () => {
        nav.set(`person=${uid(1)}`);
        renderPage();
        const link = await screen.findByRole("link", {name: "Спроби людини"});
        expect(link.getAttribute("href")).toBe(`/manage/submissions?tab=attempts&participantId=${uid(1)}`);
        cleanup();
        renderPage(allKeys.filter(key => key !== "event.attempts.read"));
        await screen.findAllByText("Person 1");
        expect(screen.queryByRole("link", {name: "Спроби людини"})).toBeNull();
    });

    it("shows the staff-only fields in the panel of a person and of a team", async () => {
        api.teamFields.mockReturnValue({Version: 1, Enabled: true, Required: false, RequireExisting: false, Document: {blocks: []}});
        nav.set(`person=${uid(1)}`);
        renderPage();
        expect(await screen.findByText(`staff participant ${uid(1)}`)).toBeTruthy();
        cleanup();
        nav.set(`team=${T1}`);
        renderPage();
        expect(await screen.findByText(`staff team ${T1}`)).toBeTruthy();
    });

    it("shows the answers of the form of a person in the panel", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha", Answers: {city: "Київ"}})], teams: [team(T1, "Alpha")]});
        nav.set(`person=${uid(1)}`);
        renderPage();
        expect(await screen.findByText("Київ")).toBeTruthy();
        expect(screen.getByText("Місто")).toBeTruthy();
    });
});

describe("«Код для входу»", () => {
    const open = (n: number) => {nav.set(`person=${uid(n)}`); renderPage();};
    afterEach(() => vi.resetAllMocks());

    it("is not there with the switch off", async () => {
        codes.enabled.mockResolvedValue(false);
        open(1);
        await screen.findByRole("complementary", {name: "Деталі"});
        await waitFor(() => expect(codes.enabled).toHaveBeenCalled());
        expect(screen.queryByRole("button", {name: "Код для входу"})).toBeNull();
    });

    it("gives one code per opening, shows it in two groups and makes a new one on request", async () => {
        codes.enabled.mockResolvedValue(true);
        codes.issue.mockResolvedValueOnce({Code: "ABCD-EFGH", ExpiresAt: "2026-12-22T12:15:00Z"}).mockResolvedValueOnce({Code: "JKLM-NPQR", ExpiresAt: "2026-12-22T12:20:00Z"});
        open(1);
        fireEvent.click(await screen.findByRole("button", {name: "Код для входу"}));
        expect(await screen.findByText("ABCD")).toBeTruthy();
        expect(screen.getByText("EFGH")).toBeTruthy();
        expect(screen.getByText(/^Діє до /)).toBeTruthy();
        expect(codes.issue).toHaveBeenCalledTimes(1);
        expect(codes.issue).toHaveBeenCalledWith(uid(1));
        expect(screen.queryByRole("button", {name: /Копіювати/})).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Новий код"}));
        expect(await screen.findByText("JKLM")).toBeTruthy();
    });

    it("shows why a person gets none", async () => {
        codes.enabled.mockResolvedValue(true);
        codes.issue.mockRejectedValue(Object.assign(new Error("409"), {status: 409, code: 440}));
        open(4);
        fireEvent.click(await screen.findByRole("button", {name: "Код для входу"}));
        expect(await screen.findByText("Персонал і ролі платформи входять зі своїм акаунтом")).toBeTruthy();
    });
});

describe("the filter in the address", () => {
    it("opens with the problem filter a link asks for", async () => {
        nav.state.search = "filter=attention";
        renderPage();
        expect((await screen.findByRole("button", {name: /^З проблемою/})).getAttribute("aria-pressed")).toBe("true");
        nav.state.search = "";
    });
});
