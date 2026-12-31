// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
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
    usePathname: () => "/manage/participants",
    useRouter: () => ({replace: (url: string) => {nav.set(url.split("?")[1] ?? ""); window.history.replaceState(null, "", url);}}),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(listener => {nav.listeners.add(listener); return () => nav.listeners.delete(listener);}, () => nav.state.search, () => nav.state.search)),
}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Participation: 1}, canManage: true})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));

import {errorDetailCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {updateManageTeam} from "@/api/manageTeams";

const api = vi.hoisted(() => ({member: vi.fn(), del: vi.fn(), hide: vi.fn(), profile: vi.fn(), decide: vi.fn(), form: vi.fn(), load: vi.fn(), resend: vi.fn(), move: vi.fn(), captain: vi.fn(), admit: vi.fn(), email: vi.fn(), replace: vi.fn(), teamFields: vi.fn(), people: vi.fn(), teams: vi.fn(), one: vi.fn(), options: vi.fn()}));
vi.mock("@/api/managePeople", () => ({
    loadPeople: (...args: unknown[]) => api.load(...args), loadTeams: (...args: unknown[]) => api.options(...args), moveParticipantToTeam: (...args: unknown[]) => api.move(...args),
    changeInvitationEmail: (...args: unknown[]) => api.email(...args), replaceTeamMember: (...args: unknown[]) => api.replace(...args),
}));
vi.mock("@/api/manageParticipants", async original => ({...(await original() as object), resendManageInvitation: (...args: unknown[]) => api.resend(...args), revokeManageInvitation: vi.fn(), decideManageParticipant: (...args: unknown[]) => api.decide(...args), getManageParticipantsTable: (...args: unknown[]) => api.people(...args), getManageParticipant: (...args: unknown[]) => api.one(...args), putManageParticipantAnswers: (...args: unknown[]) => answersApi.putAnswers(...args)}));
vi.mock("@/api/manageTeams", async original => ({...(await original() as object), transferManageTeamCaptain: (...args: unknown[]) => api.captain(...args), setManageTeamAdmission: (...args: unknown[]) => api.admit(...args), changeManageTeamMember: (...args: unknown[]) => api.member(...args), deleteManageTeam: (...args: unknown[]) => api.del(...args), setManageTeamHidden: (...args: unknown[]) => api.hide(...args), getManageTeamProfile: (...args: unknown[]) => api.profile(...args), updateManageTeam: vi.fn(), formManageTeams: (...args: unknown[]) => api.form(...args), getManageTeamsTable: (...args: unknown[]) => api.teams(...args)}));
const codes = vi.hoisted(() => ({enabled: vi.fn(), issue: vi.fn()}));
vi.mock("@/api/entryCode", () => ({getSignInCodeEnabled: () => codes.enabled(), issueSignInCode: (_: string, userID: string) => codes.issue(userID)}));
vi.mock("../add/AddPeopleDialog", () => ({AddPeopleDialog: () => <p>add people</p>}));
vi.mock("../add/NewTeamDialog", () => ({NewTeamDialog: () => <p>add team</p>}));
vi.mock("@/api/manage", async original => ({...(await original() as object), getManageConfig: async () => ({MaxTeamSize: 5})}));
vi.mock("@/api/manageTeamFields", () => ({getManageTeamFields: async () => api.teamFields() ?? null}));
const files = vi.hoisted(() => ({manage: vi.fn(), self: vi.fn()}));
vi.mock("@/api/answerFiles", async original => ({...(await original() as object), uploadManageAnswerFile: (...args: unknown[]) => files.manage(...args), uploadSelfAnswerFile: (...args: unknown[]) => files.self(...args)}));
const answersApi = vi.hoisted(() => ({staff: vi.fn(), putStaff: vi.fn(), putAnswers: vi.fn()}));
vi.mock("@/api/manageStaffFields", () => ({getManageStaffFields: (...args: unknown[]) => answersApi.staff(...args), putManageStaffFields: (...args: unknown[]) => answersApi.putStaff(...args)}));
vi.mock("@/api/manageParticipantForm", async original => ({...(await original() as object), getManageParticipantForm: async () => ({Version: 1, Enabled: true, Required: true, RequireExisting: false, Document: {blocks: [{id: "city", type: "field", key: "city", input: "text", label: "Місто"}, {id: "room", type: "field", key: "room", input: "text", label: "Аудиторія", staffOnly: true}]}})}));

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

// A server with pages over what api.load holds: the same search and filters as the real one, as far as the tests ask.
type Data = {participants: ManageParticipant[]; teams: ManageTeam[]};
type Asked = {search?: string; filters?: {Key: string; Values?: string[]}[]};
const invited = (p: ManageParticipant) => p.Invited && (p.Status === 1 || p.ConfirmedAt === null);
const teamOf = (p: ManageParticipant) => invited(p) ? p.InvitedTeamID : p.TeamID;
const views = (data: Data): ManageTeam[] => data.teams.map(item => ({...item,
    Members: data.participants.filter(p => p.Status === 2 && p.TeamID === item.ID).map(p => ({UserID: p.UserID, Name: p.Name, Email: p.Email, Pseudonym: "", Role: p.UserID === item.CaptainID ? 0 : 1})),
    PendingInvitations: data.participants.filter(p => invited(p) && p.InvitedTeamID === item.ID).map(p => ({UserID: p.UserID, Email: p.Email, Name: "", CreatedAt: p.CreatedAt, InvitationSentAt: p.InvitationSentAt})),
}));
const short = (item: ManageTeam) => !item.AdmittedManually && (!item.Admitted || (item.MinTeamSize !== null && item.MemberCount < item.MinTeamSize));
const page = <T,>(rows: T[], number: number, size: number) => ({Items: rows.slice((number - 1) * size, number * size), Total: rows.length});
const has = (text: string, needle?: string) => !needle || text.toLowerCase().includes(needle.toLowerCase());
async function peopleTable(_: string, query: Asked, number: number, size: number) {
    const data: Data = await api.load();
    const troubled = (p: ManageParticipant) => (p.Status === 1 && !p.Invited) || (invited(p) && (p.InvitationMail === "failed" || p.InvitationMail === "none")) || data.teams.some(item => item.ID === teamOf(p) && short(item));
    const rows = data.participants.filter(p => p.Status !== 3 && has(`${p.Name} ${p.Email} ${p.TeamName}`, query.search) && (query.filters ?? []).every(({Key, Values}) =>
        Key === "@attention" ? troubled(p) : Key === "@inTeam" ? Values!.includes(teamOf(p) ? "in" : "none") : Values!.includes(invited(p) ? "invited" : p.Status === 2 ? "member" : "application")));
    const count = (keep: (p: ManageParticipant) => boolean) => data.participants.filter(keep).length;
    return {...page(rows, number, size), Counts: {Participants: count(p => p.Status === 2), Applications: count(p => p.Status === 1 && !p.Invited), Invitations: count(invited), NotRegistered: 0, MailFailed: 0}};
}
async function teamsTable(_: string, query: Asked, number: number, size: number) {
    const rows = views(await api.load()).filter(item => has([item.Name, ...[...item.Members, ...item.PendingInvitations].flatMap(p => [p.Name, p.Email])].join(" "), query.search)
        && (query.filters ?? []).every(({Key}) => Key !== "@attention" || short(item)));
    return page(rows, number, size);
}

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
    answersApi.staff.mockReset().mockResolvedValue({Values: {}, Change: null});
    answersApi.putStaff.mockReset().mockResolvedValue({Values: {}, Change: null});
    answersApi.putAnswers.mockReset().mockResolvedValue(undefined);
    api.people.mockImplementation(peopleTable);
    api.teams.mockImplementation(teamsTable);
    api.one.mockImplementation(async (_: string, id: string) => (await api.load()).participants.find((p: ManageParticipant) => p.UserID === id));
    api.options.mockImplementation(async () => views(await api.load()));
    api.profile.mockImplementation(async (_: string, id: string) => ({Team: views(await api.load()).find(item => item.ID === id), Results: {Rank: 3, TeamID: "t", Name: "Alpha", RealName: "Alpha", Pseudonym: null, Individual: false, Hidden: false, Moderators: false, Admitted: true, Points: 450, Solved: 5, LastSolveAt: null, Hints: 0, HintPoints: 0, Solves: []}}));
    for (const mock of [api.del, api.hide, api.decide, api.form, api.resend, api.move, api.captain, api.admit, api.email, api.replace]) mock.mockResolvedValue({});
    nav.set("");
    window.history.replaceState(null, "", "/manage/participants");
});
afterEach(cleanup);

const allKeys = ["event.settings.read", "event.participants.update", "event.participants.delete", "event.teams.update", "event.teams.delete", "event.journal.read", "event.attempts.read"];

function renderPage(keys: string[] | undefined = allKeys) {
    const event = {EventID: "e1", Participation: 1} as never;
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManagerContext.Provider value={{event, canManage: true, canExport: true, keys}}><PeopleManager view={/view=people|person=|filter=/.test(window.location.search + nav.state.search) ? "people" : "teams"} /></ManagerContext.Provider></QueryClientProvider>);
}

describe("page of people", () => {
    it("shows no button without the key of its route, and no log without the journal key", async () => {
        nav.set("view=people");
        renderPage(["event.participants.list"]);
        await screen.findAllByText("Person 1");
        expect(screen.getByRole("searchbox", {name: "Людина, команда або пошта"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Додати"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Додати поштою"})).toBeNull();
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії: wrong@example.test"}), {key: "Enter"});
        await screen.findByRole("menuitem", {name: "Відкрити"});
        expect(screen.queryByRole("menuitem", {name: "Змінити пошту"})).toBeNull();
    });

    it("is two pages: the teams and the people, with no tabs between them", async () => {
        renderPage();
        expect(await screen.findByRole("button", {name: "Alpha"})).toBeTruthy();
        expect(screen.queryByText("Person 1", {selector: "button"})).toBeNull();
        expect(screen.queryByRole("tab")).toBeNull();
        cleanup();
        nav.set("view=people");
        renderPage();
        expect(await screen.findByRole("button", {name: "Person 1"})).toBeTruthy();
    });

    it("shows a person added and not answered by the address, in the list and in their team, with three actions", async () => {
        const added = person(6, {Name: "", Email: "added@example.test", Invited: true, TeamID: T1, TeamName: "Alpha", ConfirmedAt: null, InvitationMail: "accepted"});
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), added], teams: [team(T1, "Alpha")]});
        nav.set("view=people");
        renderPage();
        expect(await screen.findByRole("button", {name: "added@example.test"})).toBeTruthy();
        expect(await screen.findByText("Не відповів")).toBeTruthy();
        fireEvent.pointerDown(screen.getByRole("button", {name: "Дії: added@example.test"}), {button: 0, ctrlKey: false});
        for (const name of ["Надіслати ще раз", "Змінити пошту", "Прибрати"]) expect(await screen.findByRole("menuitem", {name})).toBeTruthy();
        cleanup();
        nav.set(`team=${T1}`);
        api.profile.mockResolvedValue({Team: {...team(T1, "Alpha"), Members: [{UserID: uid(1), Name: "Person 1", Email: "p1@example.test", Pseudonym: "", Role: 0}, {UserID: uid(6), Name: "", Email: "added@example.test", Pseudonym: "", Role: 1}]}, Results: null});
        renderPage();
        const card = await screen.findByRole("complementary");
        await waitFor(() => expect(card.textContent).toContain("Не відповів"));
        expect(within(card).getByRole("button", {name: "added@example.test"}).className).toContain("people-none");
    });

    it("says in the row what is wrong, and «З проблемою» keeps only such rows", async () => {
        nav.set("view=people");
        renderPage();
        await screen.findByRole("button", {name: "Person 1"});
        expect(await screen.findByText("Лист не надіслано")).toBeTruthy();
        fireEvent.click(await screen.findByRole("button", {name: "З проблемою · 2"}));
        await waitFor(() => expect(screen.queryByRole("button", {name: "Person 1"})).toBeNull());
        expect(screen.getByRole("button", {name: "Person 3"})).toBeTruthy();
        expect(screen.getByRole("button", {name: "wrong@example.test"})).toBeTruthy();
    });

    it("finds a person by address, and a team by its people", async () => {
        nav.set("view=people");
        renderPage();
        await screen.findByRole("button", {name: "Person 1"});
        fireEvent.change(screen.getByRole("searchbox", {name: "Людина, команда або пошта"}), {target: {value: "p2@"}});
        await waitFor(() => expect(screen.queryByRole("button", {name: "Person 3"})).toBeNull());
        expect(screen.getByRole("button", {name: "Person 2"})).toBeTruthy();
        cleanup();
        nav.set("");
        window.history.replaceState(null, "", "/manage/participants");
        renderPage();
        await screen.findByRole("button", {name: "Alpha"});
        fireEvent.change(screen.getByRole("searchbox", {name: "Людина, команда або пошта"}), {target: {value: "p3@"}});
        await waitFor(() => expect(screen.queryByRole("button", {name: "Alpha"})).toBeNull());
        expect(screen.getByRole("button", {name: "Beta"})).toBeTruthy();
    });

    it("says nothing about a letter the mail server took, and names only what is not normal", async () => {
        api.load.mockResolvedValue({participants: [
            person(4, {Status: 1, Invited: true, InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"}),
            person(5, {Status: 1, Invited: true, Email: "q@example.test", InvitationSentAt: new Date().toISOString(), InvitationMail: "waiting"}),
            person(6, {Status: 1, Invited: true, Email: "n@example.test", InvitationMail: "none"}),
        ], teams: [team(T1, "Alpha")]});
        nav.set("view=people");
        renderPage();
        await screen.findByText("Лист у черзі");
        expect(screen.getByText("Лист не надсилали")).toBeTruthy();
        expect(screen.queryByText(/Пошта прийняла/)).toBeNull();
        expect(screen.queryByText(/Доставлено/)).toBeNull();
    });

    it("resends from the menu of the row, and another row stays usable while it is pending", async () => {
        let release: () => void = () => undefined;
        api.resend.mockReturnValue(new Promise<void>(resolve => {release = resolve;}));
        api.load.mockResolvedValue({participants: [person(4, {Status: 1, Invited: true, InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"}), person(5, {Status: 1, Invited: true, Email: "b@example.test", InvitationSentAt: new Date().toISOString(), InvitationMail: "accepted"})], teams: []});
        nav.set("view=people");
        renderPage();
        await screen.findByRole("button", {name: "b@example.test"});
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії: p4@example.test"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Надіслати ще раз"}));
        await waitFor(() => expect(api.resend).toHaveBeenCalledTimes(1));
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії: b@example.test"}), {key: "Enter"});
        expect(await screen.findByRole("menuitem", {name: "Надіслати ще раз"})).toBeTruthy();
        release();
    });

    it("offers the move to another team in the panel of a person", async () => {
        api.options.mockResolvedValue([team(T1, "Alpha"), team(T2, "Beta")]);
        nav.set(`person=${uid(2)}`);
        renderPage();
        await screen.findByRole("button", {name: "Перемістити до команди"});
        expect(api.move).not.toHaveBeenCalled();
    });

    it("adds a person without a team by the route of the team's members, a move is for a person who has one", async () => {
        api.load.mockResolvedValue({participants: [person(7, {TeamID: null, TeamName: ""})], teams: [team(T1, "Alpha")]});
        api.options.mockResolvedValue([team(T1, "Alpha")]);
        api.member.mockResolvedValue({});
        nav.set(`person=${uid(7)}`);
        renderPage();
        fireEvent.keyDown(await screen.findByRole("button", {name: "Додати до команди"}), {key: "Enter"});
        fireEvent.click(await screen.findByText("Alpha", {selector: "[role^=menuitem] *, [role^=menuitem]"}));
        await waitFor(() => expect(api.member).toHaveBeenCalledWith("e1", T1, uid(7), "add"));
        expect(api.move).not.toHaveBeenCalled();
    });

    it("sends the captain's change and the manual admission as single calls", async () => {
        api.load.mockResolvedValue({participants: [person(3, {TeamID: T2, TeamName: "Beta"})], teams: [team(T2, "Beta", {MemberCount: 1, Admitted: false})]});
        nav.set(`team=${T2}`);
        renderPage();
        fireEvent.keyDown(await screen.findByRole("button", {name: "Дії"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Допустити вручну"}));
        await waitFor(() => expect(api.admit).toHaveBeenCalledWith("e1", T2, true));
    });


    it("says only what is not normal: no label for members or admitted teams, a reason for a team that is not admitted", async () => {
        api.load.mockResolvedValue({
            participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), person(2, {TeamID: T1, TeamName: "Alpha"}), person(3, {TeamID: T2, TeamName: "Beta"})],
            teams: [team(T1, "Alpha"), team(T2, "Beta", {Admitted: false, MemberCount: 1})],
        });
        renderPage();
        expect(await screen.findByText("Замало учасників: 1 з 2")).toBeTruthy();
        expect(screen.queryByText("Допущена")).toBeNull();
        expect(screen.queryByText("Учасник")).toBeNull();
        expect(await screen.findByText("1 / 5")).toBeTruthy();
    });

    it("approves an application in one step and forms a team after a confirmation", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"}), person(9, {Status: 1, Name: "Applicant"})], teams: [team(T1, "Alpha")]});
        nav.set("view=people");
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Схвалити"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", uid(9), "approve"));
        cleanup();
        nav.set(`team=${T1}`);
        renderPage();
        api.options.mockResolvedValue([team(T1, "Alpha", {Admitted: false, MemberCount: 1})]);
        api.form.mockResolvedValue({Fixed: 1, Skipped: 0});
        fireEvent.click(await screen.findByRole("button", {name: "Зафіксувати склад"}));
        const box = await screen.findByRole("checkbox", {name: "Допустити й команди з невідповідною кількістю учасників · 1"});
        expect(screen.getByText("Alpha: 1 з мінімум 2")).toBeTruthy();
        // One team outside the limits: nothing to do until the box is ticked.
        expect((screen.getByRole("button", {name: "Зафіксувати"}) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(box);
        fireEvent.click(screen.getByRole("button", {name: "Зафіксувати"}));
        await waitFor(() => expect(api.form).toHaveBeenCalledWith("e1", {Teams: 1, Outside: [T1], AdmitOutside: true}, T1));
    });

    it("shows the result of a team in one line with the link, renames and hides in the panel, deletes after a confirmation, opens the creation of teams", async () => {
        nav.set(`team=${T1}`);
        renderPage();
        await screen.findByText("Результат");
        expect(await screen.findByText(/3 місце · 450 балів · розвʼязано 5/)).toBeTruthy();
        expect(screen.getByRole("link", {name: "Відкрити результати"}).getAttribute("href")).toBe("/manage/results/table");
        const menu = async (name: string) => {
            fireEvent.keyDown(screen.getByRole("button", {name: "Дії"}), {key: "Enter"});
            fireEvent.click(await screen.findByRole("menuitem", {name}));
        };
        await menu("Не показувати в рейтингу");
        await waitFor(() => expect(api.hide).toHaveBeenCalledWith("e1", T1, true));
        await menu("Видалити команду");
        fireEvent.click(await screen.findByRole("button", {name: "Видалити"}));
        await waitFor(() => expect(api.del).toHaveBeenCalledWith("e1", T1));
        fireEvent.keyDown(screen.getByRole("button", {name: "Додати"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Команду"}));
        expect(await screen.findByText("add team")).toBeTruthy();
    });

    it("fixes all rosters after one question, asks again when the numbers changed, and offers it only while one is open", async () => {
        api.options.mockResolvedValue([team(T1, "Alpha"), team(T2, "Beta", {Admitted: false, MemberCount: 1})]);
        api.form.mockRejectedValueOnce(new ManageApiError(409, errorDetailCode(71729))).mockResolvedValue({Fixed: 1, Skipped: 1});
        renderPage();
        await screen.findByRole("button", {name: "Alpha"});
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії сторінки"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Зафіксувати склад команд"}));
        await screen.findByText("Beta: 1 з мінімум 2");
        fireEvent.click(screen.getByRole("button", {name: "Зафіксувати"}));
        expect(await screen.findByText("Команди змінилися. Перевірте ще раз.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Зафіксувати"}));
        await waitFor(() => expect(api.form).toHaveBeenLastCalledWith("e1", {Teams: 2, Outside: [T2], AdmitOutside: false}, undefined));
        cleanup();
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha", {Formed: true})]});
        renderPage();
        await screen.findByRole("button", {name: "Alpha"});
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії сторінки"}), {key: "Enter"});
        await screen.findByRole("menuitem", {name: "Журнал дій"});
        expect(screen.queryByRole("menuitem", {name: "Зафіксувати склад команд"})).toBeNull();
    });

    it("links a member to the attempts log filtered by the person, with the key of that log", async () => {
        nav.set(`person=${uid(1)}`);
        renderPage();
        const link = await screen.findByRole("link", {name: "Спроби людини"});
        expect(link.getAttribute("href")).toBe(`/manage/attempts?tab=attempts&participantId=${uid(1)}`);
        cleanup();
        renderPage(allKeys.filter(key => key !== "event.attempts.read"));
        await screen.findAllByText("Person 1");
        expect(screen.queryByRole("link", {name: "Спроби людини"})).toBeNull();
    });

    it("says that removing from a locked team takes the person out of the event", async () => {
        api.load.mockResolvedValue({participants: [person(2, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha", {Formed: true})]});
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Alpha"}));
        fireEvent.click(await screen.findByRole("button", {name: "Прибрати з команди"}));
        expect(await screen.findByText(/прибрано з заходу/)).toBeTruthy();
    });

    it("links a team to the attempts log filtered by the team", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha", {Formed: true})]});
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Alpha"}));
        const link = await screen.findByRole("link", {name: "Спроби команди"});
        expect(link.getAttribute("href")).toBe(`/manage/attempts?tab=attempts&teamId=${T1}`);
    });

    it("shows service fields among the others, under a lock, and edits them all by one pencil", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha", Answers: {city: "Київ"}})], teams: [team(T1, "Alpha")]});
        answersApi.staff.mockResolvedValue({Values: {room: "214"}, Change: null});
        nav.set(`person=${uid(1)}`);
        renderPage();
        expect(await screen.findByText("214")).toBeTruthy();
        expect(screen.getAllByRole("img", {name: "Бачать лише організатори"})).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", {name: "Редагувати «Анкета»"}));
        fireEvent.change(screen.getByRole("textbox", {name: /Місто/}), {target: {value: "Львів"}});
        fireEvent.change(screen.getByRole("textbox", {name: /Аудиторія/}), {target: {value: "301"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(answersApi.putStaff).toHaveBeenCalledWith("e1", "participant", uid(1), {room: "301"}));
        expect(answersApi.putAnswers).toHaveBeenCalledWith("e1", uid(1), {city: "Львів"}, {city: "Київ"});
        await screen.findByRole("button", {name: "Редагувати «Анкета»"});
    });

    it("keeps the edit open and says at the field that the person changed it meanwhile; what was saved is not sent again", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha", Answers: {city: "Київ"}})], teams: [team(T1, "Alpha")]});
        answersApi.putAnswers.mockRejectedValue(new ManageApiError(409, errorDetailCode(71338), undefined, {field: "city"}));
        nav.set(`person=${uid(1)}`);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Редагувати «Анкета»"}));
        fireEvent.change(screen.getByRole("textbox", {name: /Місто/}), {target: {value: "Львів"}});
        fireEvent.change(screen.getByRole("textbox", {name: /Аудиторія/}), {target: {value: "301"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect((screen.getByRole("textbox", {name: /Місто/}) as HTMLInputElement).value).toBe("Київ"));
        expect(screen.getByText("Відповідь змінилася, поки ви її редагували: перегляньте нову")).toBeTruthy();
        expect(answersApi.putStaff).toHaveBeenCalledTimes(1);
    });

    it("sends a file for a team as an organiser, not as a participant", async () => {
        const stored = {id: uid(900), name: "rules.pdf", size: 4, contentType: "application/pdf"};
        files.manage.mockResolvedValue(stored);
        api.teamFields.mockReturnValue({Version: 1, Enabled: true, Required: true, RequireExisting: false, Document: {blocks: [{id: "doc", type: "field", key: "doc", input: "file", label: "Документ", fileTypes: ["pdf"], maxSizeMB: 1}]}});
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha"})], teams: [team(T1, "Alpha")]});
        nav.set(`team=${T1}`);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Редагувати «Дані команди»"}));
        const file = new File(["%PDF"], "rules.pdf", {type: "application/pdf"});
        fireEvent.change(document.querySelector<HTMLInputElement>("input[type=file]")!, {target: {files: [file]}});
        await waitFor(() => expect(files.manage).toHaveBeenCalledWith("e1", "team", "doc", file));
        expect(files.self).not.toHaveBeenCalled();
        await screen.findByText("rules.pdf");
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(updateManageTeam).toHaveBeenCalledWith("e1", T1, {Name: "Alpha", Hidden: false, Fields: {doc: stored}}));
    });

    it("shows the answers of the form of a person in the panel", async () => {
        api.load.mockResolvedValue({participants: [person(1, {TeamID: T1, TeamName: "Alpha", Answers: {city: "Київ"}})], teams: [team(T1, "Alpha")]});
        nav.set(`person=${uid(1)}`);
        renderPage();
        expect(await screen.findByText("Київ")).toBeTruthy();
        expect(screen.getByText("Місто")).toBeTruthy();
    });
});

describe("pages of the server", () => {
    const many = Array.from({length: 130}, (_, index) => person(1000 + index));
    const next = () => fireEvent.click(screen.getByRole("button", {name: "Далі"}));

    it("reaches every person past the first hundred, page by page, without reading everyone", async () => {
        api.load.mockResolvedValue({participants: many, teams: []});
        nav.set("view=people");
        renderPage();
        await screen.findByRole("button", {name: "Person 1000"});
        expect(screen.getByText("Усього: 130")).toBeTruthy();
        next();
        await screen.findByRole("button", {name: "Person 1050"});
        next();
        expect(await screen.findByRole("button", {name: "Person 1129"})).toBeTruthy();
        expect(api.people).toHaveBeenCalledWith("e1", {search: "", filters: [], sort: {key: "@name", desc: false}, statuses: [1, 2]}, 3, 50);
    });

    it("sends the filters and «З проблемою» to the server", async () => {
        nav.set("view=people&filter=attention&f.state=in%3Ainvited&f.team=in%3Ain");
        window.history.replaceState(null, "", `/manage/participants?${nav.state.search}`);
        renderPage();
        await screen.findByRole("button", {name: "wrong@example.test"});
        expect(api.people).toHaveBeenCalledWith("e1", expect.objectContaining({filters: [{Key: "@state", Op: "any", Values: ["invited"]}, {Key: "@inTeam", Op: "any", Values: ["in"]}, {Key: "@attention", Op: "bool", Value: true}]}), 1, 50);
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
        const more = screen.queryByRole("button", {name: "Дії"});
        if (more) fireEvent.keyDown(more, {key: "Enter"});
        expect(screen.queryByRole("menuitem", {name: "Код для входу"})).toBeNull();
    });

    it("gives one code per opening, shows it in two groups and makes a new one on request", async () => {
        codes.enabled.mockResolvedValue(true);
        codes.issue.mockResolvedValueOnce({Code: "ABCD-EFGH", ExpiresAt: "2026-12-22T12:15:00Z"}).mockResolvedValueOnce({Code: "JKLM-NPQR", ExpiresAt: "2026-12-22T12:20:00Z"});
        open(1);
        fireEvent.keyDown(await screen.findByRole("button", {name: "Дії"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Код для входу"}));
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
        fireEvent.keyDown(await screen.findByRole("button", {name: "Дії"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Код для входу"}));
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
