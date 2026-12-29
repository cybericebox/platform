// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, render, screen, fireEvent} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {TeamRole, type TeamMember} from "@/api/eventTeams";
import type {OwnTeam} from "@/api/clientAuth";
import {ParticipationPage} from "./ParticipationPage";

const state = vi.hoisted(() => ({
    participant: null as unknown,
    guest: null as unknown,
    staff: false,
    rosterOpen: true,
    members: [] as unknown[],
    missing: [] as string[],
    stats: null as unknown,
    asArgs: [] as (string | undefined)[],
    statsStatus: 0,
    joinStatus: 0,
    push: vi.fn(),
}));
vi.mock("next/navigation", async importOriginal => ({...await importOriginal<object>(), useRouter: () => ({push: state.push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), forward: vi.fn()}), usePathname: () => "/participation"}));

vi.mock("echarts-for-react", () => ({default: () => <div data-testid="chart" />}));
vi.mock("next/link", () => ({default: ({href, children, ...rest}: {href: string; children: ReactNode}) => <a href={href} {...rest}>{children}</a>}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => state.participant}));
vi.mock("@/components/event/GuestShell", () => ({useGuestEvent: () => state.guest}));
vi.mock("@/components/event/useStaffAccess", () => ({useStaffAccess: () => ({staff: state.staff, pending: false})}));
vi.mock("@/components/event/EventLoading", () => ({EventLoading: ({label}: {label?: string}) => <div>{label}</div>}));
vi.mock("@/api/clientAuth", () => ({getJoinStatus: async () => state.joinStatus, getCurrentUser:async()=>({FirstName:"Олена",LastName:"Коваль",Email:"test@example.test"}),getParticipation: async () => ({Phase: "started", Staff: state.staff, RosterOpen: state.rosterOpen, RosterReason: state.rosterOpen ? "" : "roster_frozen_at_start"})}));
vi.mock("@/api/participantForm", async importOriginal => ({
    ...(await importOriginal<typeof import("@/api/participantForm")>()),
    getOwnParticipantAnswers: async () => ({Form: {Fields: []}, Answers: {}, Editable: true, Missing: state.missing, Blocking: false}),
}));
vi.mock("@/api/participationStats", async importOriginal => {
    const original = await importOriginal<typeof import("@/api/participationStats")>();
    return {...original, getParticipationStats: async (_eventID: string, as?: string) => {
        state.asArgs.push(as);
        if (state.statsStatus) throw new original.ParticipationStatsError(state.statsStatus);
        if (!state.stats) throw new Error("unavailable");
        return state.stats;
    }};
});
vi.mock("@/api/eventTeams", async importOriginal => ({
    ...(await importOriginal<typeof import("@/api/eventTeams")>()),
    getOwnTeamMembers: async () => state.members,
    getSelfTeamFields: async () => null,
}));

const event = {EventID: "event-1", Name: "Олімпіада", Participation: 1, StartTime: "2026-01-01T00:00:00Z", FinishTime: null};
const info = {MinTeamSize: 2, MaxTeamSize: 4};
const team = (role: number, extra: Partial<OwnTeam> = {}): OwnTeam => ({
    ID: "00000000-0000-4000-8000-0000000000aa", Name: "Сині", MemberCount: 2, ExtraFields: {}, JoinCode: "", JoinCodeExpiresAt: null, Role: role, Admitted: true, MinTeamSize: 2, MaxTeamSize: 4, ...extra,
});
const member = (id: string, name: string, role: number, own: boolean, pending = false): TeamMember => ({UserID: `00000000-0000-4000-8000-00000000000${id}`, DisplayName: name, Role: role, Own: own, Pending: pending});

function view() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    return render(<QueryClientProvider client={client}><ParticipationPage section={window.location.search.includes("tab=profile") ? "profile" : "team"} /></QueryClientProvider>);
}

beforeEach(() => {
    state.participant = null; state.guest = null; state.staff = false; state.rosterOpen = true; state.members = []; state.stats = null; state.statsStatus = 0; state.asArgs = []; state.missing = []; state.joinStatus = 0; state.push.mockReset();
    window.history.replaceState(null, "", "/participation?tab=team");
    sessionStorage.clear();
});
afterEach(cleanup);

const teamMenu = async () => { fireEvent.keyDown(await screen.findByRole("button", {name: "Дії з командою"}), {key: "ArrowDown"}); };

it("gives the captain the join link with copy and reissue", async () => {
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Captain, {JoinCode: "secret-code"})};
    state.members = [member("1", "Олена", TeamRole.Captain, true), member("2", "Іван", TeamRole.Member, false), member("3", "Марія", TeamRole.Member, false, true)];
    view();
    const writeText=vi.fn(async()=>{});
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
    const copy=await screen.findByRole("button",{name:"Копіювати запрошення"});
    expect((screen.getByRole("textbox",{name:"Посилання для запрошення"}) as HTMLInputElement).value).toBe(`${window.location.origin}/team?join=secret-code`);
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/team?join=secret-code`);
    expect(await screen.findByText("Очікує підтвердження")).toBeTruthy();
    // The captain acts on the one other member who has accepted, by icons.
    expect(await screen.findByRole("button", {name: "Виключити Іван"})).toBeTruthy();
    expect(screen.getByRole("button", {name: "Зробити капітаном: Іван"})).toBeTruthy();
    expect(screen.queryByRole("button", {name: /Марія/})).toBeNull();
    expect(screen.getByRole("button", {name: "Перевипустити посилання"})).toBeTruthy();
});

it("shows a regular member the team and its roster but no join link", async () => {
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Member)};
    state.members = [member("1", "Олена", TeamRole.Captain, false), member("2", "Іван", TeamRole.Member, true)];
    view();
    expect(await screen.findByText("Олена")).toBeTruthy();
    expect(screen.queryByLabelText("Посилання для запрошення")).toBeNull();
    expect(screen.queryByRole("button", {name: "Перевипустити посилання"})).toBeNull();
    expect(screen.queryByRole("button", {name: /^(Виключити|Зробити капітаном)/})).toBeNull();
    await teamMenu();
    expect(screen.getByRole("menuitem", {name: "Вийти з команди"})).toBeTruthy();
});

it("shows the organisers' team its size alone and a quiet line before the first solve", async () => {
    state.participant = {event, participantInfo: {...info, Staff: true}, ownTeam: team(TeamRole.Member)};
    state.members = [member("2", "Іван", TeamRole.Member, true)];
    state.stats = {Rank: 0, Points: 0, Solved: 0, Frozen: false, Me: {UserID: "u", Name: "Іван", Role: 2, JoinedAt: "2026-01-01T00:00:00Z", Points: 0, Solves: 0, FirstBloods: 0, Attempts: 0, CorrectAttempts: 0, Hints: 0},
        Team: {TeamID: "t", TeamName: "Сині", Attempts: 0, CorrectAttempts: 0, Hints: 0, FirstBloods: 0, Solves: [], Members: []}, Timeline: []};
    view();
    expect(await screen.findByText("Ще немає розвʼязань")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d з \d/);
});

it("offers an organiser of the organisers' team nothing to change in it", async () => {
    state.participant = {event, participantInfo: {...info, Staff: true}, ownTeam: team(TeamRole.Member)};
    state.members = [member("2", "Іван", TeamRole.Member, true)];
    view();
    expect(await screen.findByText("Іван")).toBeTruthy();
    expect(screen.queryByRole("button", {name: "Дії з командою"})).toBeNull();
    expect(screen.queryByRole("button", {name: "Перевипустити посилання"})).toBeNull();
});

it("hides the roster management once the roster is closed", async () => {
    state.rosterOpen = false;
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Captain, {JoinCode: "secret-code"})};
    state.members = [member("1", "Олена", TeamRole.Captain, true), member("2", "Іван", TeamRole.Member, false)];
    view();
    await screen.findByText("Олена");
    expect(screen.queryByRole("button",{name:"Копіювати запрошення"})).toBeNull();
    expect(screen.queryByRole("button", {name: /^(Виключити|Зробити капітаном)/})).toBeNull();
    expect(screen.queryByRole("button", {name: "Дії з командою"})).toBeNull();
    // The server's reason is what the section says, not a generic «closed».
    expect(screen.queryByRole("heading",{name:"Запрошення"})).toBeNull();
});

it("tells a participant without a team why the roster is closed instead of offering to create or join", async () => {
    state.rosterOpen = false;
    state.participant = {event, participantInfo: info, ownTeam: null};
    window.history.replaceState(null, "", "/participation?tab=team");
    view();
    expect(await screen.findByText("Після старту до команди додають лише організатори")).toBeTruthy();
    expect(screen.getByRole("heading", {name: "Ви ще не в команді"})).toBeTruthy();
    expect(screen.queryByRole("button", {name: "Створити команду"})).toBeNull();
    expect(screen.queryByPlaceholderText("Посилання або код команди")).toBeNull();
});

const ORG = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000c2";
const orgMember = (id: string, name: string, role: number, solves = 0) => ({UserID: id, Name: name, Role: role, JoinedAt: "2026-01-01T00:10:00Z", Points: solves * 100, Solves: solves, FirstBloods: 0, Attempts: solves * 2, CorrectAttempts: solves, Hints: 0});
const moderatorsStats = (solves: {name: string; by: string}[] = []) => ({
    Rank: 0, Points: solves.length * 100, Solved: solves.length, Frozen: false,
    Team: {
        TeamID: "00000000-0000-4000-8000-0000000000bb", TeamName: "", Attempts: solves.length * 2, CorrectAttempts: solves.length, Hints: 0, FirstBloods: 0,
        Solves: solves.map((item, index) => ({EventChallengeID: `00000000-0000-4000-8000-00000000010${index}`, ChallengeName: item.name, Category: "Web", Points: 100, SolvedAt: "2026-01-01T01:00:00Z", SolvedByUserID: item.by, SolvedByName: "Богдан Мельник", FirstBlood: false})),
        Members: [orgMember(ORG, "Богдан Мельник", 0, solves.length), orgMember(OTHER, "Ірина Гончар", 1)],
    },
    Me: orgMember(ORG, "Богдан Мельник", 0, solves.length),
    Timeline: solves.map((item, index) => ({EventChallengeID: `00000000-0000-4000-8000-00000000010${index}`, Points: 100, SolvedAt: "2026-01-01T01:00:00Z"})),
});

it("shows organizers the real moderators team, read-only", async () => {
    state.guest = event;
    state.staff = true;
    state.stats = moderatorsStats([{name: "Веб-вхід", by: ORG}]);
    view();
    expect(state.asArgs.every(value => value === "moderators")).toBe(true);
    expect((await screen.findAllByText("Богдан Мельник")).length).toBeGreaterThan(0);
    expect(screen.getByText("Ірина Гончар")).toBeTruthy();
    expect(screen.getAllByText("Команда організаторів").length).toBeGreaterThan(0);
    expect(await screen.findByText("Веб-вхід")).toBeTruthy();
    expect(screen.getByText("100", {selector: ".event-pp-numbers dd"})).toBeTruthy();
    expect(screen.queryByText(/приклад даних/)).toBeNull();
    expect(screen.queryByText("Команда «Зразок»")).toBeNull();
    expect(screen.queryByLabelText("Посилання для запрошення")).toBeNull();
    expect(screen.queryByRole("button", {name: "Дії з командою"})).toBeNull();
    expect(screen.queryByText("Місце команди")).toBeNull();
});

it("shows no solved list for the moderators team without solves, never fake numbers", async () => {
    state.guest = event;
    state.staff = true;
    state.stats = moderatorsStats();
    view();
    expect((await screen.findAllByText("Богдан Мельник")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Розвʼязані завдання/)).toBeNull();
    expect(screen.queryByText("Веб-вхід")).toBeNull();
});

it("shows the real organizer on the profile tab of the preview", async () => {
    window.history.replaceState(null, "", "/participation?tab=profile");
    state.guest = event;
    state.staff = true;
    state.stats = moderatorsStats([{name: "Веб-вхід", by: ORG}]);
    view();
    expect(await screen.findByRole("heading", {name: "Богдан Мельник"})).toBeTruthy();
    expect(screen.getByText("Власник")).toBeTruthy();
    expect(screen.queryByText("Олена Коваль")).toBeNull();
    expect(screen.getByText("Веб-вхід")).toBeTruthy();
});

it.each([409, 403])("shows the staff without a team of their own a sample, never a refusal (%s)", async status => {
    window.history.replaceState(null, "", "/participation?tab=team");
    state.guest = event;
    state.staff = true;
    state.statsStatus = status;
    view();
    expect(await screen.findByRole("heading", {name: "Команда «Зразок»"})).toBeTruthy();
    // Nothing on the page speaks to the one showing it.
    expect(screen.queryByText(/Дані вигадані/)).toBeNull();
    expect(screen.getAllByText("Учасник-зразок").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", {name: "Дії"})).toBeNull();
});

it("shows the same sample on the staff's own page", async () => {
    window.history.replaceState(null, "", "/participation?tab=profile");
    state.guest = event;
    state.staff = true;
    state.statsStatus = 403;
    view();
    expect(await screen.findByRole("heading", {name: "Учасник-зразок"})).toBeTruthy();
});

it("asks a visitor with a join link to register first and remembers the code", async () => {
    state.guest = event;
    window.history.replaceState(null, "", "/participation?tab=team&join=abc");
    view();
    expect(await screen.findByText(/спершу зареєструйтеся/)).toBeTruthy();
    expect(sessionStorage.getItem("cib_team_join_code")).toBe("abc");
});

it("sends 'Join' to /join with this browser's intent, so a registration without fields needs no second click", async () => {
    state.guest = event;
    view();
    fireEvent.click(await screen.findByRole("link", {name: "Приєднатися"}));
    expect(state.push).toHaveBeenCalledWith(expect.stringMatching(/^\/join\?continue=[0-9a-f]{32}$/));
    expect(JSON.parse(sessionStorage.getItem("event-join-intent")!).eventID).toBe("event-1");
});

it.each([[1, "Заявка на розгляді"], [3, "Заявку відхилено. Зверніться до організаторів заходу."]])("names an application in status %s instead of offering to join again", async (status, text) => {
    state.guest = event;
    state.joinStatus = status;
    view();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("link", {name: "Приєднатися"})).toBeNull();
});

const individual = {...event, Participation: 0};

it("shows a captain below the minimum the link to invite", async () => {
    window.history.replaceState(null, "", "/participation");
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Captain, {MemberCount: 1, JoinCode: "code"})};
    state.members = [member("1", "Олена", TeamRole.Captain, true)];
    view();
    await screen.findByText("Олена");
    expect(screen.getByRole("button", {name: "Копіювати запрошення"})).toBeTruthy();
    expect(screen.getByRole("tab", {name: "Команда"}).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", {name: "Я"}).getAttribute("href")).toBe("/profile");
});

it("opens the team tab for a captain with a pending invitation even when the minimum is met", async () => {
    window.history.replaceState(null, "", "/participation");
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Captain, {JoinCode: "code"})};
    state.members = [member("1", "Олена", TeamRole.Captain, true), member("2", "Іван", TeamRole.Member, false), member("3", "Марія", TeamRole.Member, false, true)];
    view();
    expect(await screen.findByText("Очікує підтвердження")).toBeTruthy();
});

it("is one page with no tabs, the person's own data on «Мій профіль»", async () => {
    window.history.replaceState(null, "", "/participation?tab=profile");
    state.participant = {event: individual, participantInfo: {...info, RealName: "Олена Коваль", AllowPseudonyms: false}, ownTeam: null};
    view();
    expect(await screen.findByText("Олена Коваль")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
});

it("does not expose invitations or duplicate locked-roster cards once formed",async()=>{
 state.participant={event,participantInfo:info,ownTeam:team(TeamRole.Captain,{Formed:true,FormedAt:"2026-10-16T10:00:00Z",JoinCode:"closed-secret"})};
 state.members=[member("1","Олена",TeamRole.Captain,true),member("2","Іван",TeamRole.Member,false)];
 view();await screen.findByText("Олена");
 expect(screen.queryByRole("button",{name:"Копіювати запрошення"})).toBeNull();
 expect(screen.queryByRole("heading",{name:"Запрошення"})).toBeNull();
 expect(screen.queryByRole("region",{name:"Підтвердити склад команди?"})).toBeNull();
 expect(screen.queryByRole("region",{name:"Розпустити команду"})).toBeNull();
 expect(screen.getByText("Олена").closest("li")!.textContent).toMatch(/капітан · ви/);
 expect(screen.queryByText(/^Склад сформовано /)).toBeNull();
 expect(screen.queryByText(/Склад команди вже зафіксовано/)).toBeNull();
});

it("confirms leaving a formed team with the verb of its question: 'Leave'", async () => {
    state.participant = {event, participantInfo: info, ownTeam: team(TeamRole.Member, {Formed: true})};
    state.members = [member("1", "Олена", TeamRole.Captain, false), member("2", "Іван", TeamRole.Member, true)];
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    view();
    await teamMenu();
    fireEvent.click(screen.getByRole("menuitem", {name: "Покинути захід"}));
    expect(await screen.findByRole("button", {name: "Покинути"})).toBeTruthy();
    expect(screen.queryByRole("button", {name: "Вийти"})).toBeNull();
});
