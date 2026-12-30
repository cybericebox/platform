// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";

const api = vi.hoisted(() => ({rules: vi.fn(), rows: vi.fn(), impact: vi.fn(), blocks: vi.fn(), create: vi.fn(), accept: vi.fn(), ret: vi.fn(), waive: vi.fn(), people: vi.fn(), toast: vi.fn(), remindNow: vi.fn(), remindSwitch: vi.fn(), del: vi.fn()}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("react-hot-toast", () => ({toast: {error: api.toast, success: api.toast}}));
vi.mock("@/api/manageRequirements", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/manageRequirements")>(),
    getFormAssignments: (...args: unknown[]) => api.rules(...args), getFormDeliveriesPage: async (...args: unknown[]) => {const read = await api.rows(...args); return Array.isArray(read) ? {rows: read, next: null} : read;},
    getAssignmentImpact: (...args: unknown[]) => api.impact(...args), setAssignmentBlocks: (...args: unknown[]) => api.blocks(...args),
    createFormRule: (...args: unknown[]) => api.create(...args), acceptDelivery: (...args: unknown[]) => api.accept(...args),
    remindAssignment: (...args: unknown[]) => api.remindNow(...args), setAssignmentRemind: (...args: unknown[]) => api.remindSwitch(...args), deleteAssignment: (...args: unknown[]) => api.del(...args),
    returnDelivery: (...args: unknown[]) => api.ret(...args), waiveDelivery: (...args: unknown[]) => api.waive(...args),
}));
vi.mock("@/api/managePeople", () => ({PEOPLE_LIMIT: 4000, loadPeople: (...args: unknown[]) => api.people(...args)}));
vi.mock("@/api/manageParticipantForm", async importOriginal => ({...await importOriginal<typeof import("@/api/manageParticipantForm")>(), getManageParticipantForm: async () => ({Version: 1, Enabled: true, Required: false, Document: {blocks: [
    {id: "a", type: "field", key: "age", input: "text", label: "Вік"}, {id: "b", type: "field", key: "doc", input: "text", label: "Документ", sensitive: true}]}})}));

const {FormRequirements} = await import("./FormRequirements");
const {ManagerContext} = await import("../managerContext");
const {ManageApiError} = await import("@/api/manage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); Object.values(api).forEach(mock => mock.mockReset());});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FORM = id(900);
const rule = (extra = {}) => ({Trigger: "manual", Audience: {kind: "all_participants"}, Presentation: "task", Dismissible: false, At: null, Gates: ["challenge.submit"], Review: "organiser", Deadline: null, AfterDeadline: "mark", Subject: "person", Remind: false, ...extra});
const assignment = (n: number, extra = {}, ruleExtra = {}) => ({ID: id(n), FormID: FORM, Rule: rule(ruleExtra), BlocksEnabled: false, BlocksNow: false, CreatedAt: "2026-12-20T10:00:00Z", ...extra});
const delivery = (n: number, State: string, extra = {}) => ({FormVersionID: id(800), UserID: id(n), AssignmentID: id(1), Presentation: "task", Dismissible: false, Gates: [], CompletedAt: null, CreatedAt: "2026-12-20T10:00:00Z", State,
    SubmittedAt: null, ReviewedAt: null, WaivedAt: null, ReviewedBy: null, WaivedBy: null, ReturnReason: "", WaiveReason: "", DeadlineAt: null, Overdue: false, AnsweredBy: null, TeamID: null, Members: 0, ...extra});
const event = {EventID: id(1), StartTime: "2026-12-21T10:00:00Z"} as PublicEventInfo;

function renderPanel(keys: string[] | undefined = ["event.forms.update", "event.requirements.review"], tab: "rules" | "answers" = "answers") {
    api.people.mockResolvedValue({participants: [{UserID: id(11), Name: "Ірина", Email: "i@example.test", DisplayName: ""}, {UserID: id(12), Name: "Петро", Email: "p@example.test", DisplayName: ""}], teams: [{ID: id(50), Name: "Альфа"}]});
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManagerContext.Provider value={{event, canManage: true, canExport: false, keys}}>
        <FormRequirements event={event} formID={FORM} canManage tab={tab} /></ManagerContext.Provider></QueryClientProvider>);
}


function nextPage(): {release: () => void; promise: Promise<unknown>} {
    let release: () => void = () => undefined;
    const promise = new Promise(resolve => {release = () => resolve({rows: [delivery(13, "accepted")], next: null});});
    return {release, promise};
}

describe("the deliveries come in pages", () => {
    it("says plainly when not every name could be read", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue({rows: [delivery(11, "submitted")], next: null});
        api.people.mockResolvedValueOnce({participants: [], teams: [], truncated: true});
        renderPanel();
        expect(await screen.findByText(/перші 4000/)).toBeTruthy();
    });

    it("asks for the next page with the cursor of the page before, until there is none", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValueOnce({rows: [delivery(11, "submitted")], next: "c1"}).mockResolvedValueOnce({rows: [delivery(12, "pending")], next: "c2"}).mockResolvedValueOnce({rows: [delivery(13, "accepted")], next: null});
        renderPanel();
        await screen.findByText("Ірина");
        await waitFor(() => expect(api.rows).toHaveBeenCalledTimes(3));
        expect(api.rows.mock.calls.map(call => call[2])).toEqual([undefined, "c1", "c2"]);
    });

    it("tells no count and no «nobody here» for rows it has not loaded yet", async () => {
        api.rules.mockResolvedValue([]);
        const second = nextPage();
        api.rows.mockResolvedValueOnce({rows: [delivery(11, "submitted")], next: "c1"}).mockReturnValueOnce(second.promise);
        renderPanel();
        await screen.findByText("Ірина");
        // the counts are of the loaded part only: no number beside a state until the last page is in
        fireEvent.pointerDown(screen.getByRole("button", {name: /Стан|Усі/}), {button: 0, ctrlKey: false});
        expect(await screen.findByRole("menuitemradio", {name: "Прийнято"})).toBeTruthy();
        expect(screen.queryByRole("menuitemradio", {name: /Прийнято · /})).toBeNull();
        fireEvent.keyDown(document.activeElement ?? document.body, {key: "Escape"});
        second.release();
        await screen.findByText("Усі");
        await waitFor(() => expect(api.rows).toHaveBeenCalledTimes(2));
        fireEvent.pointerDown(screen.getByRole("button", {name: /Стан|Усі/}), {button: 0, ctrlKey: false});
        expect(await screen.findByRole("menuitemradio", {name: "Прийнято · 1"})).toBeTruthy();
    });

    it("keeps the rows it has and offers to try again when a later page fails", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValueOnce({rows: [delivery(11, "submitted")], next: "c1"}).mockRejectedValueOnce(new ManageApiError(500)).mockResolvedValueOnce({rows: [delivery(12, "pending")], next: null});
        renderPanel();
        await screen.findByText("Ірина");
        expect(await screen.findByText("Завантажено 1, решту не вдалося")).toBeTruthy();
        expect(screen.getByText("Ірина")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Повторити"}));
        await screen.findByText("Петро");
        await waitFor(() => expect(screen.queryByText("Завантажено 1, решту не вдалося")).toBeNull());
    });

    it("keeps «Нагадати» in the menu while the answers are not all read, and takes it away when everybody has answered", async () => {
        api.rules.mockResolvedValue([assignment(1)]);
        const second = nextPage();
        api.rows.mockResolvedValueOnce({rows: [delivery(11, "accepted")], next: "c1"}).mockReturnValueOnce(second.promise);
        renderPanel(undefined, "rules");
        fireEvent.pointerDown(await screen.findByRole("button", {name: /Дії з умовою/}), {button: 0, ctrlKey: false});
        expect(await screen.findByRole("menuitem", {name: "Нагадати"})).toBeTruthy();
        fireEvent.keyDown(document.activeElement ?? document.body, {key: "Escape"});
        second.release();
        await waitFor(() => expect(api.rows).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole("menuitem", {name: "Нагадати"})).toBeNull());
    });
});
