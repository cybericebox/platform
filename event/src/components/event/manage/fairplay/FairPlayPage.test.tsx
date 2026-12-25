// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {fairplayError} from "@/api/manageFairplay";
import {caseDetailSchema, caseItemSchema, reportSchema} from "@/api/manageFairplay";

const manager = vi.hoisted(() => ({keys: undefined as string[] | undefined}));
const api = vi.hoisted(() => ({cases: vi.fn(), one: vi.fn(), timeline: vi.fn(), decide: vi.fn(), reports: vi.fn(), answer: vi.fn(), openCase: vi.fn(), tasks: vi.fn()}));
vi.mock("@/api/manageFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/manageFairplay")>(), getTasks: (...a: unknown[]) => api.tasks(...a), getCases: (...a: unknown[]) => api.cases(...a), getCase: (...a: unknown[]) => api.one(...a), getTimeline: (...a: unknown[]) => api.timeline(...a), decideCase: (...a: unknown[]) => api.decide(...a), getReports: (...a: unknown[]) => api.reports(...a), answerReport: (...a: unknown[]) => api.answer(...a), openCaseFromReport: (...a: unknown[]) => api.openCase(...a)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true, keys: manager.keys})}));
vi.mock("@/api/manageTeams", () => ({getManageTeamProfile: vi.fn().mockResolvedValue({Team: {Members: []}})}));

const analytics = vi.hoisted(() => ({data: undefined as {Sections: boolean; Sensitive: boolean} | undefined}));
vi.mock("@/components/event/manage/analytics/useAnalyticsAccess", () => ({useAnalyticsAccess: () => ({data: analytics.data, isLoading: false})}));
vi.mock("@/components/event/manage/analytics/AnalyticsIntegrity", () => ({AnalyticsIntegrity: () => <p>signals of the event</p>}));

const {FairPlayPage} = await import("./FairPlayPage");
const names = () => api.tasks.mockResolvedValue([{ID: ID(30), Name: "Мережа"}]);
beforeEach(() => {
    names();
    api.reports.mockResolvedValue([]);
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(() => { manager.keys = undefined; analytics.data = undefined; cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const teams = [{ID: ID(1), Role: "subject", Name: "Альфа"}, {ID: ID(2), Role: "related", Name: "Бета"}];
const item = caseItemSchema.parse({ID: ID(10), Rule: "foreign_flag", Level: "strong", Status: "open", Sequence: 1, OpenedAt: "2026-10-01T10:00:00Z", UpdatedAt: "2026-10-01T10:00:00Z", Teams: teams, FactCount: 1});
const detail = caseDetailSchema.parse({...item, Facts: [{Kind: "foreign_flag_sent", ChallengeID: ID(30), At: "2026-10-01T10:00:00Z", Payload: {}}], Decisions: []});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><FairPlayPage /></QueryClientProvider>);

describe("FairPlayPage", () => {
    it("lists a case with its rule, teams and a neutral level, never a verdict", async () => {
        api.cases.mockResolvedValue([item]);
        mount();
        expect(await screen.findByText("Чужий прапор")).toBeTruthy();
        expect(screen.getByText("Альфа · Бета")).toBeTruthy();
        expect(screen.getByText("Сильна ознака")).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/винн/i);
    });
    it("shows the shared empty state for a time line without rows", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]);
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        const empty = await screen.findByText("Розвʼязань і хибних відповідей немає");
        expect(empty.closest("[data-empty-state]")).toBeTruthy();
        expect(screen.queryByRole("region", {name: "Розвʼязання й хибні відповіді двох команд"})).toBeNull();
    });
    it("shows the words of the report a case was opened from", async () => {
        const fromReport = caseDetailSchema.parse({...item, Rule: "report", Teams: [teams[0]], Facts: [], Decisions: []});
        api.cases.mockResolvedValue([caseItemSchema.parse({...item, Rule: "report", Teams: [teams[0]]})]); api.one.mockResolvedValue(fromReport);
        const report = (n: number, over: object) => reportSchema.parse({ID: ID(n), TeamID: ID(1), Kind: "problem", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", ...over});
        api.reports.mockResolvedValue([report(50, {Body: "Хтось підказує прапори", OpenedCaseID: ID(10)}), report(51, {Body: "Інше", OpenedCaseID: ID(11)})]);
        mount();
        fireEvent.click(await screen.findByRole("row", {name: /: Альфа$/}));
        const dialog = within(await screen.findByRole("dialog"));
        expect(await dialog.findByText("Хтось підказує прапори")).toBeTruthy();
        expect(dialog.queryByText("Інше")).toBeNull();
    });
    it("shows deleted texts of an old case and reads nothing from its facts", async () => {
        const erased = caseDetailSchema.parse({...item, Status: "decided", TextsErased: true, TeamNotifiedAt: "2026-10-02T10:00:00Z", Facts: [{Kind: "rare_wrong_shared", ChallengeID: ID(30), At: "2026-10-01T10:00:00Z", Payload: {}}, {Kind: "report_filed", ChallengeID: null, At: "2026-10-01T10:00:00Z", Payload: {}}],
            Decisions: [{Kind: "decision", Outcome: 1, Reason: "", DecidedAt: "2026-10-02T10:00:00Z"}]});
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(erased); api.timeline.mockResolvedValue([]);
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        expect(await screen.findByText(/Однакова хибна відповідь у двох команд: текст видалено/)).toBeTruthy();
        expect(screen.getByText(/Команда надіслала звернення/)).toBeTruthy();
        expect(screen.getByText("Текст видалено")).toBeTruthy();
        expect(screen.getByText(/Команда отримала|Текст видалено/, {selector: ".event-fairplay__message"})).toBeTruthy();
    });
    it("asks for a reason beside its field, and does not send without it", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        fireEvent.click(await screen.findByLabelText("Попередити"));
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        const field = await screen.findByLabelText("Причина");
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("Вкажіть причину")).toBeTruthy();
        expect(api.decide).not.toHaveBeenCalled();
    });
    it("preselects nothing: the save button waits for a choice", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]);
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        const save = await screen.findByRole("button", {name: "Зберегти рішення"}) as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        expect((screen.getByLabelText("Попередити") as HTMLInputElement).checked).toBe(false);
        fireEvent.click(screen.getByLabelText("Попередити"));
        expect(save.disabled).toBe(false);
    });
    it("shows the facts but no decision to someone without the right to decide", async () => {
        manager.keys = ["event.stats.sensitive.read"];
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]);
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        expect(await screen.findByText("Факти")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Зберегти рішення"})).toBeNull();
        expect(screen.queryByLabelText("Попередити")).toBeNull();
    });
    it("names the machine failure in words and hides an unknown code", async () => {
        const make = (failure: string) => reportSchema.parse({ID: ID(50), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", Body: "X", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {desired: "Running", actual: "Running", ready: false, failure}}});
        const {machinesLine} = await import("./ReportDialog");
        expect(machinesLine(make("ImagePull"))).toBe("Машини: запускаються · не вдалося завантажити образ");
        expect(machinesLine(make("weird_code"))).toBe("Машини: запускаються");
        expect(machinesLine(reportSchema.parse({ID: ID(51), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", Body: "X", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {actual: "none"}}}))).toBe("Машини: не запущені");
    });
    it("sends a warning with the reason", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        fireEvent.click(await screen.findByLabelText("Попередити"));
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Прапор іншої команди"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", ID(10), {Outcome: 1, Reason: "Прапор іншої команди"}));
    });
    it("puts the server's error about the reason beside the reason", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]);
        api.decide.mockRejectedValue(new ManageApiError(400, fairplayError.reason));
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        fireEvent.click(await screen.findByLabelText("Попередити"));
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Текст"}});
        fireEvent.click(screen.getByRole("button", {name: "Зберегти рішення"}));
        expect(await screen.findByText("Причина має бути від 1 до 1000 символів")).toBeTruthy();
        expect(screen.getByLabelText("Причина").getAttribute("aria-invalid")).toBe("true");
    });
    it("asks once more before suspending a team", async () => {
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]); api.decide.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        fireEvent.click(await screen.findByLabelText("Призупинити команду"));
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
        api.cases.mockResolvedValue([item]); api.one.mockResolvedValue(detail); api.timeline.mockResolvedValue([]); api.reports.mockResolvedValue([report]);
        mount();
        fireEvent.click(await screen.findByText("Чужий прапор"));
        expect(await screen.findByText("Факти")).toBeTruthy();
        expect(screen.queryByLabelText("Попередити")).toBeNull();
        fireEvent.keyDown(document.activeElement ?? document.body, {key: "Escape"});
        cleanup();
        mount();
        fireEvent.click(await screen.findByText("Незгода"));
        expect(await screen.findByRole("button", {name: "Відкрити випадок"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Надіслати відповідь"})).toBeNull();
        cleanup();
        manager.keys = ["event.stats.sensitive.read", "event.verdicts.decide"];
        mount();
        fireEvent.click(await screen.findByText("Незгода"));
        expect(await screen.findByRole("button", {name: "Надіслати відповідь"})).toBeTruthy();
    });
    it("answers a report and offers a case", async () => {
        const report = reportSchema.parse({ID: ID(50), TeamID: ID(1), TeamName: "Альфа", Kind: "problem", ChallengeID: ID(30), Body: "Машина не стартує", Status: "open", CreatedAt: "2026-10-01T10:00:00Z", Context: {machines: {desired: "Running", actual: "Running", ready: true}}});
        api.cases.mockResolvedValue([]); api.reports.mockResolvedValue([report]); api.answer.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByText("Машина не стартує"));
        expect((await screen.findAllByText("Машини: працюють")).length).toBe(2);
        expect(screen.getByRole("button", {name: "Відкрити випадок"})).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Відповідь"), {target: {value: "Перезапустили"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати відповідь"}));
        await waitFor(() => expect(api.answer).toHaveBeenCalledWith("e1", ID(50), "Перезапустили"));
    });
    it("has the signals as a second tab, for the sensitive level only", async () => {
        api.cases.mockResolvedValue([item]);
        mount();
        expect(screen.queryByRole("tab", {name: "Сигнали"})).toBeNull();
        cleanup();
        analytics.data = {Sections: true, Sensitive: true};
        mount();
        fireEvent.click(screen.getByRole("tab", {name: "Сигнали"}));
        expect(screen.getByText("signals of the event")).toBeTruthy();
        expect(window.location.search).toBe("?tab=signals");
        fireEvent.click(screen.getByRole("tab", {name: "Випадки"}));
        expect(await screen.findByText("Чужий прапор")).toBeTruthy();
    });
});
