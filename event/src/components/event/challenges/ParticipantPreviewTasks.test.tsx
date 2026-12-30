// @vitest-environment jsdom
import {afterEach, beforeAll, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {previewBoardKey} from "@/api/participantPreview";
import {ChallengeModal} from "./ChallengeModal";
import {ChallengesBoard} from "./ChallengesBoard";
import type {OwnChallenge} from "@/api/participantChallenges";

const opened = vi.hoisted(() => vi.fn());
const switches = vi.hoisted(() => ({busy: null as "starting" | "stopping" | null, tasks: true, status: 2, participation: 0, team: null as null | {Formed: boolean}}));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => ({active: true, state: {status: switches.status, userID: "user", team: switches.team, tasks: switches.tasks}, infraBusy: switches.busy, config: {BoardView: "tiles"}})}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => null}));
vi.mock("@/components/event/GuestShell", () => ({useGuestEvent: () => ({EventID: "event", Tag: "event", Name: "Event", Participation: switches.participation, StartTime: "2099-10-16T12:00:00Z", FinishTime: null})}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => null}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: opened}));
// No page of the event asks for an agreement here.
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManagePages: () => Promise.resolve([])}));
// The run lengths are a platform setting read once: answered here so the counts below are the preview's own calls.
vi.mock("@/api/testRunLengths", async importOriginal => ({...await importOriginal<typeof import("@/api/testRunLengths")>(),
    getTestRunLengths: () => Promise.resolve({AllowedMinutes: [15, 30, 60], DefaultMinutes: 60})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const selection = "22222222-2222-4222-8222-222222222222";
const rawTask = "11111111-1111-4111-8111-111111111111";
const base: OwnChallenge = {...fixtureChallenge, ID: `${selection}:${rawTask}`, EventChallengeID: `${selection}:${rawTask}`, PreviewTaskID: rawTask,
    PreviewSelectionID: selection, PreviewDynamic: false, PreviewCanStart: true, PreviewRunID: null, EventExerciseID: selection, Lab: null,
    Snapshot: {...fixtureChallenge.Snapshot, name: "Task", description: {}}, Infrastructure: false, HintsEnabled: true,
    SolvedAt: null, HintCostTotal: 0, AttemptsLeft: null, MaxAttempts: null, SolveCount: null,
    Files: [{FileID: rawTask, Name: "task.txt", Size: 12}],
    Hints: [{ID: "h", Cost: 0, Level: "nudge", Unlocked: false, Content: null, UnlockedAt: null, UnlockedByName: ""}],
};
const reply = (Data: unknown, status = 200) => new Response(JSON.stringify({Data}), {status});
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function () {this.removeAttribute("open");};
});
afterEach(() => {Object.assign(switches, {busy: null, tasks: true, status: 2, participation: 0, team: null});  cleanup(); fetchMock.mockReset(); opened.mockReset(); vi.restoreAllMocks();});
function mount(challenge = base) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    client.setQueryData(previewBoardKey("event"), {Challenges: [challenge], Stages: []});
    const onAccepted = vi.fn();
    const view = render(<QueryClientProvider client={client}><ChallengeModal challenge={challenge} eventID="event" mode="preview" teamMode={false} finished={false} showDifficulty showHints onAccepted={onAccepted} onClose={() => {}} /></QueryClientProvider>);
    return {client, onAccepted, ...view};
}
it("renders static downloads, unlocks actual hints, submits and reads only own preview solves", async () => {
    const {onAccepted} = mount();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", {name: /task.txt/}).hasAttribute("href")).toBe(false);
    fetchMock.mockResolvedValueOnce(reply({ID: "h", Cost: 0, Unlocked: true, Content: "Server hint"}));
    fireEvent.click(screen.getByRole("button", {name: /^Підказка/}));
    expect(await screen.findByText("Server hint")).toBeTruthy();
    fetchMock.mockResolvedValueOnce(reply({Correct: true}));
    fireEvent.change(screen.getByLabelText("Відповідь"), {target: {value: "ICE{test}"}});
    fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
    await waitFor(() => expect(onAccepted).toHaveBeenCalled());
    fetchMock.mockResolvedValueOnce(reply({Items: [], Total: 0}));
    fireEvent.click(screen.getByRole("tab", {name: /^Розвʼяза/}));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes(`/manage/participant-preview/selections/${selection}/tasks/${rawTask}/`))).toBe(true);
    expect(opened).not.toHaveBeenCalled();
});
it("starts a dynamic run on click, polls preparation and opens the ready service through preview proxy", async () => {
    const {client} = mount({...base, Infrastructure: true, PreviewDynamic: true, Snapshot: {...base.Snapshot, description: {root: {type:"root", children:[{type:"copy-block", children:[{type:"variable",varName:"web"}]}]}}, placeholders:[{key:"web",kind:"external.link",device_name:"web"}]}});
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(reply({ID: rawTask, SelectionID: selection, Dynamic: true, ExpiresAt: "2099-10-16T12:00:00Z"}));
    fetchMock.mockResolvedValueOnce(reply({Phase: "pending", Ready: false, Gateways: []}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.querySelector(".ib-cmodal__desc")).toBeNull();
    fetchMock.mockResolvedValueOnce(reply({Phase: "ready", Ready: true, Gateways: [], Access: [{Device: "web", Port: 80, Protocol: "http", URL: "https://lab.test"}]}));
    await act(async () => {await client.refetchQueries({queryKey: ["event-challenge-lab", "preview", "event", base.EventChallengeID], exact: true});});
    const tab = {opener: null, close: vi.fn(), location: {href: "about:blank"}};
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const posted: {action: string; target: string; fields: Record<string, string>}[] = [];
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (this: HTMLFormElement) {
        posted.push({action: this.action, target: this.target, fields: Object.fromEntries([...new FormData(this).entries()].map(([name, value]) => [name, String(value)]))});
    });
    fetchMock.mockResolvedValueOnce(reply({URL: "https://lab.test/_auth", Grant: "preview.grant", ExpiresAt: "2099-10-16T12:00:00Z"}));
    fireEvent.click(await screen.findByRole("button", {name: "Відкрити в новій вкладці"}));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({action: "https://lab.test/_auth", target: expect.stringMatching(/^cib-lab-./), fields: {grant: "preview.grant", next: "/"}});
    expect(tab.location.href).toBe("about:blank");
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("/manage/participant-preview/"))).toBe(true);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain(`/selections/${selection}/proxy`);
});
it("keeps a refused launch actionable without calling any competition lab", async () => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    fetchMock.mockResolvedValueOnce(reply({}, 409));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    expect(await screen.findByText("Не вдалося запустити стенд")).toBeTruthy();
    expect(screen.getByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(`/selections/${selection}/start`);
});

it.each([[172509], [172517], [172508]])("says there are no free resources when the test capacity is full (%s)", async code => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({Status: {Code: code, Message: "full"}, Data: null}), {status: 409}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    expect(await screen.findByText("Немає вільних ресурсів для демонстраційного стенда. Спробуйте пізніше або виберіть коротший запуск.")).toBeTruthy();
    expect(screen.getByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
});

it("treats a laboratory that is still starting as a wait, not a failure", async () => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({Status: {Code: 72706, Message: "starting"}, Data: null}), {status: 409}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    expect((await screen.findByText("Тестовий стенд запускається, зачекайте")).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", {name: "Спробувати ще раз"})).toBeNull();
    expect(screen.getByRole("button", {name: "Запустити стенд"})).toBeTruthy();
});

it("names the running labs at the test-lab cap and stops only the one chosen, then starts", async () => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    const running = [{ID: "lab-studio", Name: "SQL injection", ExpiresAt: "2099-01-01T00:00:00Z"}, {ID: "lab-preview", Name: "Port scan", EventID: "other-event", ExpiresAt: "2099-01-01T00:00:00Z"}];
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({Status: {Code: 70963, Message: "limit", Context: {running}}, Data: null}), {status: 409}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    expect(await screen.findByText("«SQL injection» — у студії модулів")).toBeTruthy();
    expect(screen.getByText("«Port scan» — у демонстрації заходу")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(new Response(null, {status: 204}));
    fetchMock.mockResolvedValueOnce(reply({ID: rawTask, SelectionID: selection, Dynamic: true, ExpiresAt: "2099-10-16T12:00:00Z"}));
    fetchMock.mockResolvedValue(reply({Phase: "pending", Ready: false, Gateways: []}));
    fireEvent.click(screen.getAllByRole("button", {name: "Зупинити"})[0]);
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(fetchMock.mock.calls[1][0]).toContain("/labs/lab-studio");
    expect(fetchMock.mock.calls[1][1]).toMatchObject({method: "DELETE"});
    expect(fetchMock.mock.calls[2][0]).toContain(`/selections/${selection}/start`);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("lab-preview"))).toBe(false);
});

it("starts the preview's laboratory for the chosen length", async () => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    const length = await screen.findByRole("button", {name: "Тривалість"});
    expect(length.textContent).toContain("1 год");
    fireEvent.pointerDown(length, {button: 0, ctrlKey: false});
    fireEvent.click(await screen.findByRole("menuitemradio", {name: "30 хв"}));
    fetchMock.mockResolvedValueOnce(reply({ID: rawTask, SelectionID: selection, Dynamic: true, ExpiresAt: "2099-10-16T12:00:00Z"}));
    fetchMock.mockResolvedValue(reply({Phase: "pending", Ready: false, Gateways: []}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    await waitFor(() => expect(fetchMock.mock.calls[0]?.[0]).toContain(`/selections/${selection}/start`));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({LeaseMinutes: 30});
});

it("shows the start in progress on the busy button", async () => {
    mount({...base, Infrastructure: true, PreviewDynamic: true});
    await screen.findByRole("button", {name: "Тривалість"});
    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", {name: "Запустити стенд"}));
    const busy = await screen.findByRole("button", {name: "Запускаємо…"});
    expect(busy.getAttribute("data-busy")).toBe("true");
});

it.each([false, undefined])("does not offer a dynamic launch the event cannot run: %s", canStart => {
    mount({...base, Infrastructure: true, PreviewDynamic: true, PreviewCanStart: canStart});
    expect(screen.queryByRole("button", {name: "Запустити стенд"})).toBeNull();
    expect(screen.getByText("Стенди для цього заходу вимкнено.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
});

it("loads the normal participant board from selected preview tasks before the event starts", async () => {
    fetchMock.mockResolvedValueOnce(reply({ServerNow: "2026-10-16T12:00:00Z", Challenges: [{...base, ID: rawTask, EventChallengeID: rawTask}]}));
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><ChallengesBoard /></QueryClientProvider>);
    expect(await screen.findByRole("button", {name: /^Task/})).toBeTruthy();
    // The board of the demonstration only (its gates' pages are answered above): nothing of a participant.
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(["https://api.test/api/events/event/manage/participant-preview/board"]);
    expect(client.getQueryData(["event-own-challenges", "event"])).toBeUndefined();
    expect(client.getQueryData(["event-moderators-board", "event"])).toBeUndefined();
});

let counter = 0;
const rawId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const dynamicTask = (name: string, overrides: Partial<OwnChallenge> = {}): OwnChallenge => ({...base, PreviewTaskID: rawId(), Snapshot: {...base.Snapshot, name}, Infrastructure: true, PreviewDynamic: true, ...overrides});
const mountBoard = (...challenges: OwnChallenge[]) => {
    fetchMock.mockResolvedValue(reply({ServerNow: "2026-10-16T12:00:00Z", Challenges: challenges.map(task => ({...task, ID: task.PreviewTaskID, EventChallengeID: task.PreviewTaskID}))}));
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ChallengesBoard /></QueryClientProvider>);
};

it("shows a dynamic task without a run with the whole-card loader while the labs launch, and static tasks stay open", async () => {
    switches.busy = "starting";
    mountBoard(dynamicTask("Web lab"), {...base, Snapshot: {...base.Snapshot, name: "Static task"}, PreviewTaskID: rawId()});
    const card = await screen.findByRole("button", {name: /^Web lab/});
    expect(card.getAttribute("aria-disabled")).toBe("true");
    expect(card.getAttribute("aria-label")).toContain("Запускаємо стенд…");
    expect(card.getAttribute("aria-busy")).toBe("true");
    expect(card.textContent).not.toContain("Запустіть інфраструктуру");
    expect(card.querySelector(".ib-tile__loading-logo")).toBeTruthy();
    fireEvent.click(card);
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(screen.getByRole("button", {name: /^Static task/}).getAttribute("aria-disabled")).toBeNull();
});

it("opens a dynamic task that has a run, and one whose launch failed or ended so its own button can retry", async () => {
    mountBoard(dynamicTask("Running", {PreviewRunID: "run"}), dynamicTask("Retry"));
    expect((await screen.findByRole("button", {name: /^Running/})).getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("button", {name: /^Retry/}).getAttribute("aria-disabled")).toBeNull();
});

// The demonstration goes from registration to the tasks: before the registration and without a team there are none.
it.each([
    ["simulated registration not finished", {status: 0}],
    ["no simulated team in a team event", {participation: 1, team: null}],
])("shows no tasks with %s", async (_name, patch) => {
    Object.assign(switches, patch);
    mountBoard(dynamicTask("Web lab"));
    await act(async () => {});
    expect(screen.queryByRole("button", {name: /^Web lab/})).toBeNull();
});

it.each([
    ["a team that is not formed before the start", {participation: 1, team: {Formed: false}}],
])("shows the test tasks when 'Show tasks' is on and %s", async (_name, patch) => {
    Object.assign(switches, patch);
    mountBoard(dynamicTask("Web lab"));
    expect(await screen.findByRole("button", {name: /^Web lab/})).toBeTruthy();
    // the line at the top already says it is a view: no second explanation
    expect(screen.queryByText("Учасники побачать ці завдання лише після старту заходу.")).toBeNull();
    expect(screen.queryByText(/Готуємо вашу участь/)).toBeNull();
});

