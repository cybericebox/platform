// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ManageLifecycle} from "@/api/manage";
import type {ManageStage, StageTeams} from "@/api/manageStages";
import type {PublicEventInfo} from "@/api/publicEventInfo";

const api = vi.hoisted(() => ({list: vi.fn(), update: vi.fn(), create: vi.fn(), teams: vi.fn(), setTeams: vi.fn(), copyTeams: vi.fn(), preview: vi.fn(), extend: vi.fn(), allTeams: vi.fn(), toastOk: vi.fn()}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/components/event/manage/ManageDateField", () => ({ManageDateField: ({id, title, value, onChange, disabled}: {id: string; title: string; value: string; onChange: (value: string) => void; disabled: boolean}) => <input id={id} aria-label={title} value={value} disabled={disabled} onChange={change => onChange(change.target.value)} />}));
vi.mock("react-hot-toast", () => ({toast: {error: vi.fn(), success: api.toastOk}}));
vi.mock("@/api/manageStages", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/manageStages")>(),
    getManageStages: (...args: unknown[]) => api.list(...args),
    updateManageStage: (...args: unknown[]) => api.update(...args),
    createManageStage: (...args: unknown[]) => api.create(...args),
    getStageTeams: (...args: unknown[]) => api.teams(...args),
    setStageTeams: (...args: unknown[]) => api.setTeams(...args),
    copyStageTeams: (...args: unknown[]) => api.copyTeams(...args),
    previewStageTeams: (...args: unknown[]) => api.preview(...args),
    extendStage: (...args: unknown[]) => api.extend(...args),
}));
vi.mock("@/api/manageTeams", async importOriginal => ({...await importOriginal<typeof import("@/api/manageTeams")>(), getManageTeams: (...args: unknown[]) => api.allTeams(...args)}));

const {StagesManager} = await import("./StagesManager");
const {ManagerContext} = await import("./managerContext");
const {ManageApiError} = await import("@/api/manage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); Object.values(api).forEach(mock => mock.mockReset());});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stage = (n: number, extra: Partial<ManageStage> = {}): ManageStage => ({
    ID: id(n), Name: `Частина ${n}`, RatingWeight: 1, StartMode: 0, StartedAt: null, CountdownSeconds: 10, OpensAt: `2026-10-0${n}T10:00:00Z`, ClosesAt: `2026-10-0${n}T12:00:00Z`,
    LabRetentionMinutes: null, OpensWithEvent: false, ClosesWithEvent: false, State: "upcoming", First: false, Last: false, DeployLeadMinutes: 0, ...extra,
});
const lifecycle = {Configured: true, StartAt: "2026-10-01T10:00:00Z", FinishAt: "2026-10-03T12:00:00Z"} as ManageLifecycle;
const everybody: StageTeams = {Mode: 0, Count: 3, Teams: []};

function renderManager() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    return render(<QueryClientProvider client={client}><ManagerContext.Provider value={{event: {} as PublicEventInfo, canManage: true, canExport: false}}>
        <StagesManager eventID="e1" lifecycle={lifecycle} canManage />
    </ManagerContext.Provider></QueryClientProvider>);
}
const row = (n: number) => screen.getByRole("listitem", {name: `Частина «Частина ${n}»`});
const teamPage = {Items: [{ID: id(101), Name: "Альфа"}, {ID: id(102), Name: "Бета"}], Total: 2};

describe("start of a stage", () => {
    it("creates a stage started by its button with a countdown", async () => {
        api.list.mockResolvedValue([]);
        api.create.mockResolvedValue(stage(1));
        renderManager();
        fireEvent.click(await screen.findByRole("button", {name: "Додати частину"}));
        const form = await screen.findByRole("form", {name: "Нова частина"});
        fireEvent.change(within(form).getByRole("textbox", {name: /Назва/}), {target: {value: "Фінал"}});
        fireEvent.change(within(form).getByLabelText("Відкривається"), {target: {value: "2026-10-01T13:00"}});
        fireEvent.change(within(form).getByLabelText("Закривається"), {target: {value: "2026-10-01T14:00"}});
        expect(within(form).queryByLabelText("Відлік перед стартом, с")).toBeNull();
        fireEvent.click(within(form).getByRole("radio", {name: "За кнопкою"}));
        fireEvent.change(within(form).getByLabelText("Відлік перед стартом, с"), {target: {value: "30"}});
        fireEvent.click(within(form).getByRole("button", {name: "Додати частину"}));
        await waitFor(() => expect(api.create).toHaveBeenCalledWith("e1", expect.objectContaining({Name: "Фінал", StartMode: 1, CountdownSeconds: 30})));
    });

    it("labels the dates of a stage started by its button as the plan and still requires both", async () => {
        api.list.mockResolvedValue([]);
        api.create.mockResolvedValue(stage(1));
        renderManager();
        fireEvent.click(await screen.findByRole("button", {name: "Додати частину"}));
        const form = await screen.findByRole("form", {name: "Нова частина"});
        fireEvent.change(within(form).getByRole("textbox", {name: /Назва/}), {target: {value: "Фінал"}});
        fireEvent.click(within(form).getByRole("radio", {name: "За кнопкою"}));
        const add = within(form).getByRole("button", {name: "Додати частину"}) as HTMLButtonElement;
        expect(add.disabled).toBe(true);
        fireEvent.change(within(form).getByLabelText("План початку"), {target: {value: "2026-10-01T13:00"}});
        fireEvent.change(within(form).getByLabelText("План завершення"), {target: {value: "2026-10-01T14:00"}});
        fireEvent.click(add);
        await waitFor(() => expect(api.create).toHaveBeenCalledWith("e1", expect.objectContaining({Name: "Фінал", StartMode: 1, OpensAt: new Date("2026-10-01T13:00").toISOString(), ClosesAt: new Date("2026-10-01T14:00").toISOString()})));
    });

    it("refuses a countdown outside 0..120 next to the field", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true, StartMode: 1})]);
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.change(within(first).getByLabelText("Відлік перед стартом, с"), {target: {value: "500"}});
        expect(within(first).getByText(/від 0 до 120/)).toBeTruthy();
        expect((within(first).getByRole("button", {name: "Зберегти"}) as HTMLButtonElement).disabled).toBe(true);
    });

    it("changes the start of an upcoming stage and offers no choice once the stage is open", async () => {
        api.list.mockResolvedValue([stage(1, {First: true}), stage(2, {State: "open", Last: true})]);
        api.update.mockResolvedValue(stage(1, {StartMode: 1}));
        renderManager();
        await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        expect(within(row(2)).queryByRole("radio", {name: "За кнопкою"})).toBeNull();
        fireEvent.click(within(row(1)).getByRole("radio", {name: "За кнопкою"}));
        fireEvent.click(within(row(1)).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(api.update).toHaveBeenCalledWith("e1", id(1), expect.objectContaining({StartMode: 1, CountdownSeconds: 10})));
    });
});

describe("teams of a stage", () => {
    it("says everybody takes part, or how many chosen teams do", async () => {
        api.list.mockResolvedValue([stage(1, {First: true}), stage(2, {Last: true})]);
        api.teams.mockImplementation(async (_event: string, stageID: string) => stageID === id(1) ? everybody : {Mode: 1, Count: 2, Teams: []});
        renderManager();
        expect(await within(await screen.findByRole("listitem", {name: "Частина «Частина 1»"})).findByText("Беруть участь: усі команди")).toBeTruthy();
        expect(await within(row(2)).findByText("Беруть участь: обрані команди (2)")).toBeTruthy();
    });

    it("chooses teams and saves them", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true})]);
        api.teams.mockResolvedValue(everybody);
        api.allTeams.mockResolvedValue(teamPage);
        api.setTeams.mockResolvedValue({Mode: 1, Count: 1, Teams: [{TeamID: id(102), Name: "Бета", ReasonCode: "manual"}]});
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.click(await within(first).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", {name: "Обрані команди"}));
        // Nothing is said before a try to save; the try is refused beside the list.
        expect(within(dialog).queryByText("Оберіть хоча б одну команду.")).toBeNull();
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        expect(await within(dialog).findByText("Оберіть хоча б одну команду.")).toBeTruthy();
        expect(api.setTeams).not.toHaveBeenCalled();
        fireEvent.click(await within(dialog).findByRole("checkbox", {name: "Бета"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(api.setTeams).toHaveBeenCalledWith("e1", id(1), {Mode: 1, TeamIDs: [id(102)], Confirm: false}));
        await waitFor(() => expect(within(first).getByText("Беруть участь: обрані команди (1)")).toBeTruthy());
    });

    it("takes the first places of the rating, shows who goes on, names the tie at the border and saves with its reason", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, State: "closed"}), stage(2, {Last: true})]);
        api.teams.mockResolvedValue(everybody);
        api.allTeams.mockResolvedValue(teamPage);
        api.preview.mockResolvedValue({FromPartID: null, Total: 5, ResultsFrozen: true,
            Teams: [{Place: 1, TeamID: id(101), Name: "Альфа", Rating: 91.5, Points: 0}, {Place: 2, TeamID: id(102), Name: "Бета", Rating: 80, Points: 0}],
            TiedAtBoundary: [{Place: 3, TeamID: id(103), Name: "Гамма", Rating: 80, Points: 0}]});
        api.setTeams.mockResolvedValue({Mode: 1, Count: 3, Teams: []});
        renderManager();
        const second = await screen.findByRole("listitem", {name: "Частина «Частина 2»"});
        fireEvent.click(await within(second).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", {name: "Обрані команди"}));
        // The sources are closed until asked for; one opens at a time.
        expect(within(dialog).queryByRole("group", {name: "Взяти за рейтингом"})).toBeNull();
        fireEvent.click(within(dialog).getByRole("button", {name: "Взяти за рейтингом"}));
        const rating = await within(dialog).findByRole("group", {name: "Взяти за рейтингом"});
        // Nothing is asked of the server before the rule is valid; the error stands beside the field.
        fireEvent.click(within(rating).getByRole("button", {name: "Показати"}));
        expect((await within(rating).findByRole("alert")).textContent).toBe("Вкажіть ціле число від 1.");
        expect(api.preview).not.toHaveBeenCalled();
        fireEvent.change(within(rating).getByLabelText("Скільки перших місць"), {target: {value: "2"}});
        fireEvent.click(within(rating).getByRole("button", {name: "Показати"}));
        await waitFor(() => expect(api.preview).toHaveBeenCalledWith("e1", id(2), {from: "event", top: 2}));
        expect(await within(rating).findByText("Підсумки заморожено для учасників: список на зараз.")).toBeTruthy();
        expect(within(rating).getByRole("list", {name: "Команди за рейтингом"}).textContent).toContain("Альфа");
        expect(within(rating).getByRole("button", {name: "Обрати (2)"})).toBeTruthy();
        fireEvent.click(within(rating).getByRole("checkbox", {name: /Гамма/}));
        fireEvent.click(within(rating).getByRole("button", {name: "Обрати (3)"}));
        await waitFor(() => expect(api.setTeams).toHaveBeenCalledWith("e1", id(2), {Mode: 1, TeamIDs: [id(101), id(102), id(103)], Confirm: false, ReasonCode: "top_of_rating"}));
    });

    it("shows a server refusal of the rule beside the field", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, State: "closed"}), stage(2, {Last: true})]);
        api.teams.mockResolvedValue(everybody);
        api.allTeams.mockResolvedValue(teamPage);
        api.preview.mockRejectedValue(new ManageApiError(400, 1197));
        renderManager();
        fireEvent.click(await within(await screen.findByRole("listitem", {name: "Частина «Частина 2»"})).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", {name: "Обрані команди"}));
        // The sources are closed until asked for; one opens at a time.
        expect(within(dialog).queryByRole("group", {name: "Взяти за рейтингом"})).toBeNull();
        fireEvent.click(within(dialog).getByRole("button", {name: "Взяти за рейтингом"}));
        const rating = await within(dialog).findByRole("group", {name: "Взяти за рейтингом"});
        fireEvent.change(within(rating).getByLabelText("Скільки перших місць"), {target: {value: "3"}});
        fireEvent.click(within(rating).getByRole("button", {name: "Показати"}));
        const alert = await within(rating).findByRole("alert");
        expect(alert.textContent).toBe("Вкажіть або місця, або рейтинг.");
        expect(within(rating).getByLabelText("Скільки перших місць").getAttribute("aria-invalid")).toBe("true");
    });

    it("asks to confirm when teams would lose an open stage, then sends it again with the confirmation", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true, State: "open"})]);
        api.teams.mockResolvedValue({Mode: 1, Count: 2, Teams: [{TeamID: id(101), Name: "Альфа", ReasonCode: "manual"}, {TeamID: id(102), Name: "Бета", ReasonCode: "manual"}]});
        api.allTeams.mockResolvedValue(teamPage);
        api.setTeams.mockRejectedValueOnce(new ManageApiError(409, 1193, undefined, {teams: 1, names: ["Бета"]})).mockResolvedValueOnce({Mode: 1, Count: 1, Teams: [{TeamID: id(101), Name: "Альфа", ReasonCode: "manual"}]});
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.click(await within(first).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(await within(dialog).findByRole("checkbox", {name: "Бета"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        expect(await screen.findByText(/Втратять доступ: Бета/)).toBeTruthy();
        expect(api.setTeams).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", {name: "Прибрати"}));
        await waitFor(() => expect(api.setTeams).toHaveBeenLastCalledWith("e1", id(1), {Mode: 1, TeamIDs: [id(101)], Confirm: true}));
    });

    it("names at most five teams that would lose the stage, then says how many more", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true, State: "open"})]);
        api.teams.mockResolvedValue({Mode: 1, Count: 2, Teams: [{TeamID: id(101), Name: "Альфа", ReasonCode: "manual"}]});
        api.allTeams.mockResolvedValue(teamPage);
        api.setTeams.mockRejectedValueOnce(new ManageApiError(409, 1193, undefined, {teams: 7, names: ["А", "Б", "В", "Г", "Д", "Е", "Є"]}));
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.click(await within(first).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(await within(dialog).findByRole("checkbox", {name: "Бета"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        expect(await screen.findByText("Втратять доступ: А, Б, В, Г, Д і ще 2")).toBeTruthy();
    });

    it("offers a search of the teams only when there are more than ten", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true})]);
        api.teams.mockResolvedValue(everybody);
        api.allTeams.mockResolvedValue({Items: Array.from({length: 11}, (_, i) => ({ID: id(200 + i), Name: `Команда ${i}`})), Total: 11});
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.click(await within(first).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", {name: "Обрані команди"}));
        const search = await within(dialog).findByRole("searchbox", {name: "Пошук команди"});
        fireEvent.change(search, {target: {value: "Команда 10"}});
        expect(within(dialog).getAllByRole("checkbox").filter(box => (box as HTMLInputElement).closest("li")).length).toBe(1);
    });

    it("fills the teams from another stage", async () => {
        api.list.mockResolvedValue([stage(1, {First: true}), stage(2, {Last: true})]);
        api.teams.mockResolvedValue(everybody);
        api.allTeams.mockResolvedValue(teamPage);
        api.copyTeams.mockResolvedValue({Mode: 1, Count: 1, Teams: [{TeamID: id(101), Name: "Альфа", ReasonCode: "took_part"}]});
        renderManager();
        await screen.findByRole("listitem", {name: "Частина «Частина 2»"});
        fireEvent.click(await within(row(2)).findByRole("button", {name: "Змінити команди"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", {name: "Обрані команди"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Взяти з частини"}));
        fireEvent.keyDown(within(dialog).getAllByRole("button", {name: "Взяти з частини"})[1], {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Частина 1"}));
        fireEvent.click(within(dialog).getByRole("checkbox", {name: "Лише ті, що надсилали відповіді"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Взяти"}));
        await waitFor(() => expect(api.copyTeams).toHaveBeenCalledWith("e1", id(2), {FromPartID: id(1), TookPartOnly: true, Confirm: false}));
    });
});

describe("extending an open stage", () => {
    it("moves the end for everybody by the minutes given", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true, State: "open"})]);
        api.teams.mockResolvedValue(everybody);
        api.extend.mockResolvedValue(undefined);
        renderManager();
        const first = await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        fireEvent.click(within(first).getByRole("button", {name: "Продовжити"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("На скільки хвилин"), {target: {value: "0"}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Продовжити"}));
        expect(within(dialog).getByText(/від 1 до 720/)).toBeTruthy();
        expect(api.extend).not.toHaveBeenCalled();
        fireEvent.change(within(dialog).getByLabelText("На скільки хвилин"), {target: {value: "30"}});
        expect(within(dialog).getByText(/Новий кінець:/)).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", {name: "Продовжити"}));
        await waitFor(() => expect(api.extend).toHaveBeenCalledWith("e1", id(1), 30));
    });

    it("offers it only on an open stage", async () => {
        api.list.mockResolvedValue([stage(1, {First: true, Last: true})]);
        api.teams.mockResolvedValue(everybody);
        renderManager();
        await screen.findByRole("listitem", {name: "Частина «Частина 1»"});
        expect(screen.queryByRole("button", {name: "Продовжити"})).toBeNull();
    });
});
