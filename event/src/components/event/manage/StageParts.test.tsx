// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {useState} from "react";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider, useQuery} from "@tanstack/react-query";
import type {ManageStage, StageTeams} from "@/api/manageStages";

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

const {StageTeamsLine} = await import("./StageTeams");
const {StageExtendDialog} = await import("./StageExtend");
const {getManageStages} = await import("@/api/manageStages");
const {ManageApiError} = await import("@/api/manage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); Object.values(api).forEach(mock => mock.mockReset());});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stage = (n: number, extra: Partial<ManageStage> = {}): ManageStage => ({
    ID: id(n), Name: `Частина ${n}`, RatingWeight: 1, StartMode: 0, KeepReadable: true, StartedAt: null, CountdownSeconds: 10, OpensAt: `2026-10-0${n}T10:00:00Z`, ClosesAt: `2026-10-0${n}T12:00:00Z`,
    LabRetentionMinutes: null, State: "upcoming", First: false, Last: false, DeployLeadMinutes: 0, ...extra,
});
const everybody: StageTeams = {Mode: 0, Count: 3, Teams: []};

// The parts of the event as the tab “Time” holds them: the teams line of each and the “Extend” of an open one.
function Parts() {
    const {data = []} = useQuery({queryKey: ["stages"], queryFn: () => getManageStages("e1")});
    const [extending, setExtending] = useState<ManageStage | null>(null);
    return <ol>{data.map(item => <li key={item.ID} aria-label={`Частина «${item.Name}»`}>
        <StageTeamsLine eventID="e1" stage={item} others={data} canRead canEdit />
        {item.State === "open" && <button type="button" onClick={() => setExtending(item)}>Продовжити</button>}
    </li>)}{extending && <StageExtendDialog eventID="e1" stage={extending} onClose={() => setExtending(null)} onDone={() => undefined} />}</ol>;
}
function renderManager() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    return render(<QueryClientProvider client={client}><Parts /></QueryClientProvider>);
}
const row = (n: number) => screen.getByRole("listitem", {name: `Частина «Частина ${n}»`});
const teamPage = {Items: [{ID: id(101), Name: "Альфа"}, {ID: id(102), Name: "Бета"}], Total: 2};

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
        fireEvent.click(await within(dialog).findByRole("checkbox", {name: "Альфа"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(api.setTeams).toHaveBeenCalledWith("e1", id(1), {Mode: 1, TeamIDs: [id(102)], Confirm: false}));
        await waitFor(() => expect(within(first).getByText("Беруть участь: обрані команди (1)")).toBeTruthy());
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
        const search = await within(dialog).findByRole("searchbox", {name: "Пошук команди"});
        fireEvent.change(search, {target: {value: "Команда 10"}});
        expect(within(dialog).getAllByRole("checkbox").filter(box => (box as HTMLInputElement).closest("li")).length).toBe(1);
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
