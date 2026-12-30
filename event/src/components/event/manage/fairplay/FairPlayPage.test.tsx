// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {fairplayError} from "@/api/manageFairplay";
import {caseDetailSchema, caseItemSchema, reportSchema} from "@/api/manageFairplay";

const nav = vi.hoisted(() => ({search: ""}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(nav.search)}));
const manager = vi.hoisted(() => ({keys: undefined as string[] | undefined}));
const api = vi.hoisted(() => ({cases: vi.fn(), one: vi.fn(), teams: vi.fn(), add: vi.fn(), decide: vi.fn(), reports: vi.fn(), answer: vi.fn(), openCase: vi.fn(), tasks: vi.fn(), caseReports: vi.fn()}));
vi.mock("@/api/manageFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/manageFairplay")>(), getTasks: (...a: unknown[]) => api.tasks(...a), getCase: (...a: unknown[]) => api.one(...a), getCaseTeams: (...a: unknown[]) => api.teams(...a), openCase: (...a: unknown[]) => api.add(...a), decideCase: (...a: unknown[]) => api.decide(...a), getCaseReports: (...a: unknown[]) => api.caseReports(...a), answerReport: (...a: unknown[]) => api.answer(...a), openCaseFromReport: (...a: unknown[]) => api.openCase(...a), getCasesPage: (...a: unknown[]) => api.cases(...a), getReportsPage: (...a: unknown[]) => api.reports(...a)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true, keys: manager.keys})}));
vi.mock("@/api/manageTeams", () => ({getManageTeamProfile: vi.fn().mockResolvedValue({Team: {Members: []}})}));

const {clearPageCache} = await import("@host/lib/pageCache");
const {FairPlayPage} = await import("./FairPlayPage");
const openReports = () => {nav.search = "tab=reports";};
const names = () => api.tasks.mockResolvedValue([{ID: ID(30), Name: "Мережа"}]);
beforeEach(() => {
    names();

    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(() => { nav.search = ""; window.history.replaceState(null, "", "/"); clearPageCache(); manager.keys = undefined; cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const teams = [{ID: ID(1), Role: "subject", Name: "Альфа"}, {ID: ID(2), Role: "related", Name: "Бета"}];
const item = caseItemSchema.parse({ID: ID(10), Rule: "foreign_flag", Level: "strong", Status: "open", Sequence: 1, OpenedAt: "2026-10-01T10:00:00Z", UpdatedAt: "2026-10-01T10:00:00Z", Teams: teams, FactCount: 1, ChallengeID: ID(30), ChallengeName: "Мережа", HappenedAt: "2026-10-01T10:00:00Z"});
const detail = caseDetailSchema.parse({...item, Facts: [{Kind: "foreign_flag_sent", ChallengeID: ID(30), At: "2026-10-01T10:00:00Z", Payload: {}, Person: "Максим Ткач"}],
    Events: [{Kind: "solved", TeamID: ID(2), ChallengeID: ID(30), At: "2026-10-01T09:00:00Z"}, {Kind: "first_open", TeamID: ID(1), ChallengeID: ID(30), At: "2026-10-01T09:30:00Z"}], Decisions: []});
const page = <T,>(Items: T[]) => ({Items, Total: Items.length});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><FairPlayPage reports={nav.search.includes("tab=reports")} /></QueryClientProvider>);

async function pickOutcome(label: string) {
    fireEvent.keyDown(await screen.findByRole("button", {name: "Рішення"}), {key: "Enter"});
    fireEvent.click(await screen.findByRole("menuitemradio", {name: new RegExp(`^${label}`)}));
}

describe("FairPlayPage", () => {
    it.each([["", "Порушень ще немає.", "Порушень не знайдено"], ["tab=reports", "Звернень ще немає", "Звернень не знайдено"]])("says what is empty on the tab %s, and «nothing found» only for a search", async (tab, empty, notFound) => {
        nav.search = tab;
        api.cases.mockResolvedValue(page([])); api.reports.mockResolvedValue(page([]));
        mount();
        expect(await screen.findByText(empty)).toBeTruthy();
        expect(screen.queryByText(notFound)).toBeNull();
        fireEvent.change(screen.getByRole("searchbox"), {target: {value: "нема"}});
        expect(await screen.findByText(notFound)).toBeTruthy();
    });
    it("keeps the two tabs apart, names the tab in the address and counts what waits", async () => {
        api.cases.mockImplementation(async (_event: string, query: {status: string[]}) => page(query.status[0] === "open" ? [item] : []));
        mount();
        expect(await screen.findByText("Альфа")).toBeTruthy();
        expect((await screen.findByRole("tab", {name: /Нові/})).textContent).toBe("Нові1");
        expect(screen.queryByRole("columnheader", {name: "Рішення"})).toBeNull();
        fireEvent.click(screen.getByRole("tab", {name: "Вирішені"}));
        expect(await screen.findByText("Порушень ще немає.")).toBeTruthy();
        expect(window.location.search).toBe("?tab=done");
        expect(api.cases).toHaveBeenCalledWith("e1", expect.objectContaining({status: ["decided"]}));
    });
    it("says what happened in one row, with no level and no verdict", async () => {
        api.cases.mockResolvedValue(page([item]));
        mount();
        expect(await screen.findByText("Надіслано прапор іншої команди")).toBeTruthy();
        expect(screen.getByText("прапор команди «Бета»")).toBeTruthy();
        expect(screen.getByText("Мережа")).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/винн|Сильна ознака/i);
    });
    it("opens a case beside its table with the moments in order, and the row stays marked", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        const panel = await screen.findByRole("complementary");
        expect(await within(panel).findByRole("list", {name: "Факти"})).toBeTruthy();
        expect(within(panel).getByRole("list", {name: "Факти"}).textContent).toMatch(/Бета розвʼязали це завдання.*Альфа вперше відкрили завдання.*Надіслали прапор команди «Бета» \(Максим Ткач\)/);
        expect(screen.getByRole("button", {name: "Альфа", hidden: true}).closest("tr")!.getAttribute("aria-selected")).toBe("true");
    });
    it("adds a record from the head of the page: the team and what happened are asked for beside their fields", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        api.teams.mockResolvedValue([{ID: ID(1), Name: "Альфа"}]); api.add.mockResolvedValue(detail);
        mount();
        await screen.findByText("Альфа");
        fireEvent.click(screen.getByRole("button", {name: "Додати запис"}));
        const add = await screen.findByRole("button", {name: "Додати"}) as HTMLButtonElement;
        await waitFor(() => expect(add.disabled).toBe(false));
        fireEvent.click(add);
        expect(await screen.findByText("Виберіть команду", {selector: ".ib-field__error"})).toBeTruthy();
        expect(screen.getByText("Опишіть, що сталося")).toBeTruthy();
        expect(api.add).not.toHaveBeenCalled();
        choose("Команда", "Альфа");
        fireEvent.change(screen.getByLabelText("Що сталося"), {target: {value: " Підказували вголос "}});
        fireEvent.click(add);
        await waitFor(() => expect(api.add).toHaveBeenCalledWith("e1", {TeamID: ID(1), Note: "Підказували вголос"}));
    });
    it("narrows the tasks by the module, names the module of a chosen task and searches the lists", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        api.teams.mockResolvedValue([{ID: ID(1), Name: "Альфа"}]);
        api.tasks.mockResolvedValue([{ID: ID(30), Name: "Мережа", ModuleID: "m1", ModuleName: "Мережі"}, {ID: ID(31), Name: "Шифр", ModuleID: "m2", ModuleName: "Крипто"}]);
        mount();
        await screen.findByText("Альфа");
        fireEvent.click(screen.getByRole("button", {name: "Додати запис"}));
        await screen.findByRole("button", {name: "Модуль"});
        const open = (name: string) => fireEvent.keyDown(screen.getByRole("button", {name}), {key: "Enter"});
        const shown = () => screen.getAllByRole("menuitemradio").map(item => item.textContent);
        // A task first: its module fills in.
        open("Завдання");
        expect(shown()).toEqual(["Без завдання", "МережаМережі", "ШифрКрипто"]);
        // Each task says its module at the right, whole in the title.
        expect(document.querySelector('[data-overflow-tip="Крипто"]')?.textContent).toBe("Крипто");
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук"}), {target: {value: "нема такого"}});
        expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
        expect(screen.getByText("Нічого не знайдено")).toBeTruthy();
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук"}), {target: {value: "шиф"}});
        expect(shown()).toEqual(["ШифрКрипто"]);
        fireEvent.click(screen.getByRole("button", {name: "Очистити пошук"}));
        expect(shown()).toHaveLength(3);
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук"}), {target: {value: "шиф"}});
        fireEvent.click(screen.getByRole("menuitemradio", {name: /Шифр/}));
        await waitFor(() => expect(screen.getByRole("button", {name: "Модуль"}).textContent).toContain("Крипто"));
        // Another module: its tasks only, and the task of the other one is let go.
        open("Модуль");
        fireEvent.click(screen.getByRole("menuitemradio", {name: "Мережі"}));
        await waitFor(() => expect(screen.getByRole("button", {name: "Завдання"}).textContent).toContain("Без завдання"));
        open("Завдання");
        expect(shown()).toEqual(["Без завдання", "МережаМережі"]);
    });
    it("offers no new record without the right to decide", async () => {
        manager.keys = ["event.fairplay.view"];
        api.cases.mockResolvedValue(page([item]));
        mount();
        await screen.findByText("Альфа");
        expect(screen.queryByRole("button", {name: "Додати запис"})).toBeNull();
    });
    it("shows the words of the report a case was opened from", async () => {
        const fromReport = caseDetailSchema.parse({...item, Rule: "report", Teams: [teams[0]], Facts: [], Decisions: []});
        api.cases.mockResolvedValue(page([caseItemSchema.parse({...item, Rule: "report", Teams: [teams[0]]})])); api.one.mockResolvedValue(fromReport);
        const report = (n: number, over: object) => reportSchema.parse({ID: ID(n), TeamID: ID(1), Kind: "problem", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", ...over});
        api.caseReports.mockResolvedValue([report(50, {Body: "Хтось підказує прапори", OpenedCaseID: ID(10)})]);
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        expect(await screen.findByText("Хтось підказує прапори")).toBeTruthy();
        expect(api.caseReports).toHaveBeenCalledWith("e1", ID(10));
    });
    it("shows deleted texts of an old case and reads nothing from its facts", async () => {
        const erased = caseDetailSchema.parse({...item, Status: "decided", TextsErased: true, TeamNotifiedAt: "2026-10-02T10:00:00Z", Facts: [{Kind: "rare_wrong_shared", ChallengeID: ID(30), At: "2026-10-01T10:00:00Z", Payload: {}}, {Kind: "report_filed", ChallengeID: null, At: "2026-10-01T10:00:00Z", Payload: {}}],
            Decisions: [{Kind: "decision", Outcome: 1, Reason: "", DecidedAt: "2026-10-02T10:00:00Z"}]});
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(erased);
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        expect(await screen.findByText(/Однакова хибна відповідь у двох команд: текст видалено/)).toBeTruthy();
        expect(screen.getByText(/Команда надіслала звернення/)).toBeTruthy();
        expect(screen.getByText("Текст видалено")).toBeTruthy();
        expect(screen.getByText(/Команда отримала|Текст видалено/, {selector: ".event-fairplay__message"})).toBeTruthy();
    });
    it("asks for a reason beside its field, and does not send without it", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        await pickOutcome("Попередження");
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        const field = await screen.findByLabelText("Причина");
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("Вкажіть причину")).toBeTruthy();
        expect(api.decide).not.toHaveBeenCalled();
    });
    it("preselects nothing: the save button waits for a choice", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        const save = await screen.findByRole("button", {name: "Зберегти рішення"}) as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        await pickOutcome("Попередження");
        expect(save.disabled).toBe(false);
    });
    it("shows the facts but no decision to someone without the right to decide", async () => {
        manager.keys = ["event.stats.sensitive.read"];
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        expect(await screen.findByRole("list", {name: "Факти"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Зберегти рішення"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Рішення"})).toBeNull();
    });
    it("names the machine failure in words and hides an unknown code", async () => {
        const make = (failure: string) => reportSchema.parse({ID: ID(50), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", Body: "X", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {desired: "Running", actual: "Running", ready: false, failure}}});
        const {machinesLine} = await import("./ReportDialog");
        expect(machinesLine(make("ImagePull"))).toBe("Стенд: запускається · не вдалося завантажити образ");
        expect(machinesLine(make("weird_code"))).toBe("Стенд: запускається");
        expect(machinesLine(reportSchema.parse({ID: ID(51), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", Body: "X", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {actual: "none"}}}))).toBe("Стенд: не запущений");
    });
    it("sends a warning with the reason", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        await pickOutcome("Попередження");
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Прапор іншої команди"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", ID(10), {Outcome: 1, Reason: "Прапор іншої команди"}));
    });
    it("puts the server's error about the reason beside the reason", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail);
        api.decide.mockRejectedValue(new ManageApiError(400, fairplayError.reason));
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        await pickOutcome("Попередження");
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Текст"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        expect(await screen.findByText("Причина має бути від 1 до 1000 символів")).toBeTruthy();
        expect(screen.getByLabelText("Причина").getAttribute("aria-invalid")).toBe("true");
    });
    it("asks once more before suspending a team", async () => {
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        await pickOutcome("Призупинити команду");
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Повторно"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        expect(await screen.findByText("Підтвердити рішення?")).toBeTruthy();
        expect(api.decide).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", ID(10), {Outcome: 3, Reason: "Повторно", TeamID: ID(1)}));
    });
    it("an organiser with only attempts.update opens a case of an appeal, but neither answers it nor decides", async () => {
        manager.keys = ["event.stats.sensitive.read", "event.attempts.update"];
        const report = reportSchema.parse({ID: ID(50), TeamID: ID(1), TeamName: "Альфа", Kind: "appeal", Body: "Незгода", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {}});
        api.cases.mockResolvedValue(page([item])); api.one.mockResolvedValue(detail); api.reports.mockResolvedValue(page([report]));
        mount();
        fireEvent.click(await screen.findByText("Альфа"));
        expect(await screen.findByRole("list", {name: "Факти"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Рішення"})).toBeNull();
        fireEvent.keyDown(document.activeElement ?? document.body, {key: "Escape"});
        cleanup();
        openReports();
        mount();
        fireEvent.click(await screen.findByText("Незгода"));
        expect(await screen.findByRole("button", {name: "Додати в порушення"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Надіслати відповідь"})).toBeNull();
        cleanup();
        manager.keys = ["event.stats.sensitive.read", "event.verdicts.decide"];
        openReports();
        mount();
        fireEvent.click(await screen.findByText("Незгода"));
        expect(await screen.findByRole("button", {name: "Надіслати відповідь"})).toBeTruthy();
    });
    const choose = (field: string, option: string) => {
        fireEvent.keyDown(screen.getByRole("button", {name: field}), {key: "Enter"});
        fireEvent.click(screen.getByRole("menuitemradio", {name: new RegExp(`^${option}`)}));
    };
    const many = (count: number) => Array.from({length: count}, (_, index) => caseItemSchema.parse({...item, ID: ID(1000 + index), Teams: [{ID: ID(1), Role: "subject", Name: `Команда ${index + 1}`}]}));
    it("reaches every case past the first hundred, page by page", async () => {
        const all = many(130);
        api.cases.mockImplementation(async (_event: string, query: {page: number; pageSize: number}) => ({Items: all.slice((query.page - 1) * query.pageSize, query.page * query.pageSize), Total: all.length}));
        mount();
        expect(await screen.findByText("Команда 1")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Команда 51")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Команда 130")).toBeTruthy();
        expect(api.cases).toHaveBeenLastCalledWith("e1", {page: 3, pageSize: 50, search: "", status: ["open"], rule: undefined, kind: undefined, teamId: undefined});
    });
    it("sends the search and the order of the address to the server", async () => {
        nav.search = new URLSearchParams({q: "Аль", sort: "opened", dir: "desc"}).toString();
        window.history.replaceState(null, "", `/?${nav.search}`);
        api.cases.mockResolvedValue({Items: [item], Total: 1});
        mount();
        expect(await screen.findByText("Альфа")).toBeTruthy();
        await waitFor(() => expect(api.cases).toHaveBeenCalledWith("e1", expect.objectContaining({search: "Аль", sortBy: "opened", sortDir: "desc", status: ["open"]})));
    });
    it("answers a report and offers a case", async () => {
        const report = reportSchema.parse({ID: ID(50), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", ChallengeID: ID(30), Body: "Машина не стартує", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {desired: "Running", actual: "Running", ready: true}}});
        api.cases.mockResolvedValue(page([])); api.reports.mockResolvedValue(page([report])); api.answer.mockResolvedValue({});
        openReports();
        mount();
        fireEvent.click(await screen.findByText("Машина не стартує"));
        // The state of the machines is told in the details only: the table has one fact in a column.
        expect((await screen.findAllByText("Стенд: працює")).length).toBe(1);
        expect(screen.getByRole("button", {name: "Додати в порушення"})).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Відповідь"), {target: {value: "Перезапустили"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати відповідь"}));
        await waitFor(() => expect(api.answer).toHaveBeenCalledWith("e1", ID(50), "Перезапустили"));
    });
});
