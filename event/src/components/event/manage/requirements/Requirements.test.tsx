// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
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
vi.mock("@/api/managePeople", () => ({loadPeople: (...args: unknown[]) => api.people(...args)}));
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

function renderPanel(keys: string[] | undefined = ["event.forms.update", "event.requirements.review"], tab: "rules" | "answers" = "answers", registration = 2) {
    const event = {EventID: id(1), StartTime: "2026-12-21T10:00:00Z", Registration: registration} as PublicEventInfo;
    api.people.mockResolvedValue({participants: [{UserID: id(11), Name: "Ірина", Email: "i@example.test", DisplayName: ""}, {UserID: id(12), Name: "Петро", Email: "p@example.test", DisplayName: ""}], teams: [{ID: id(50), Name: "Альфа"}]});
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManagerContext.Provider value={{event, canManage: true, canExport: false, keys}}>
        <FormRequirements event={event} formID={FORM} canManage tab={tab} /></ManagerContext.Provider></QueryClientProvider>);
}

describe("the decisions on the answers", () => {
    it("shows the buttons by the state and by the key, and a team as one row", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([delivery(11, "submitted"), delivery(12, "pending"), delivery(13, "accepted"), delivery(14, "returned", {TeamID: id(50), Members: 3, ReturnReason: "Нечитабельно"})]);
        renderPanel();
        await screen.findByText("Ірина");
        const rows = screen.getAllByRole("row");
        const of = (text: string) => rows.find(row => within(row).queryByText(text)) as HTMLElement;
        expect(within(of("Ірина")).getByRole("button", {name: "Прийняти"})).toBeTruthy();
        expect(within(of("Ірина")).getByRole("button", {name: "Повернути"})).toBeTruthy();
        expect(within(of("Петро")).queryByRole("button", {name: "Прийняти"})).toBeNull();
        expect(within(of("Петро")).getByRole("button", {name: /Інші дії/})).toBeTruthy();
        expect(within(of("Петро")).queryByRole("button", {name: "Прийняти"})).toBeNull();
        expect(within(of("Альфа · 3")).getByText("Нечитабельно")).toBeTruthy();
        expect(within(of("Альфа · 3")).getByRole("button", {name: /Інші дії/})).toBeTruthy();
        cleanup();
        renderPanel(["event.forms.update"]);
        await screen.findByText("Ірина");
        expect(screen.queryByRole("button", {name: "Прийняти"})).toBeNull();
    });

    it("accepts in one step and sends the decision on the row of the team with its user id", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([delivery(11, "submitted"), delivery(14, "submitted", {TeamID: id(50), Members: 3})]);
        api.accept.mockResolvedValue({});
        renderPanel();
        await screen.findByText("Ірина");
        fireEvent.click(within(screen.getAllByRole("row").find(row => within(row).queryByText("Ірина")) as HTMLElement).getByRole("button", {name: "Прийняти"}));
        await waitFor(() => expect(api.accept).toHaveBeenCalledWith(id(1), FORM, id(11)));
        fireEvent.click(within(screen.getAllByRole("row").find(row => within(row).queryByText("Альфа · 3")) as HTMLElement).getByRole("button", {name: "Прийняти"}));
        await waitFor(() => expect(api.accept).toHaveBeenLastCalledWith(id(1), FORM, id(14)));
    });

    it("asks for a reason beside its field and shows the server's refusal there too", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([delivery(11, "submitted")]);
        api.ret.mockRejectedValueOnce(new ManageApiError(400, 1333)).mockResolvedValueOnce({});
        renderPanel();
        fireEvent.click(await screen.findByRole("button", {name: "Повернути"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", {name: "Повернути"}));
        expect(within(dialog).getByRole("alert").textContent).toContain("Вкажіть причину");
        expect(api.ret).not.toHaveBeenCalled();
        fireEvent.change(within(dialog).getByLabelText("Причина"), {target: {value: "  Не видно  "}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Повернути"}));
        await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toContain("Вкажіть причину"));
        fireEvent.click(within(dialog).getByRole("button", {name: "Повернути"}));
        await waitFor(() => expect(api.ret).toHaveBeenLastCalledWith(id(1), FORM, id(11), "Не видно"));
    });
});

describe("switching the gates on", () => {
    it("shows the impact first and sends the number that was shown", async () => {
        api.rules.mockResolvedValue([assignment(1)]);
        api.rows.mockResolvedValue([]);
        api.impact.mockResolvedValue({People: 12, Teams: 4});
        api.blocks.mockResolvedValue(assignment(1, {BlocksEnabled: true, BlocksNow: true}));
        renderPanel(undefined, "rules");
        fireEvent.click(await screen.findByRole("switch", {name: "Блокує"}));
        expect(await screen.findByText("Заблокує людей: 12, команд: 4.")).toBeTruthy();
        expect(api.blocks).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", {name: "Увімкнути"}));
        await waitFor(() => expect(api.blocks).toHaveBeenCalledWith(id(1), FORM, id(1), true, 12));
        await waitFor(() => expect((screen.getByRole("switch", {name: "Блокує"}) as HTMLInputElement).checked).toBe(true));
    });

    it("shows the new numbers when the count changed (71334) and asks again", async () => {
        api.rules.mockResolvedValue([assignment(1)]);
        api.rows.mockResolvedValue([]);
        api.impact.mockResolvedValue({People: 12, Teams: 4});
        api.blocks.mockRejectedValueOnce(new ManageApiError(409, 1334, undefined, {people: 15, teams: 5})).mockResolvedValueOnce(assignment(1, {BlocksEnabled: true}));
        renderPanel(undefined, "rules");
        fireEvent.click(await screen.findByRole("switch", {name: "Блокує"}));
        fireEvent.click(await screen.findByRole("button", {name: "Увімкнути"}));
        expect(await screen.findByText(/Кількість змінилася. Тепер заблокує людей: 15, команд: 5./)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Увімкнути"}));
        await waitFor(() => expect(api.blocks).toHaveBeenLastCalledWith(id(1), FORM, id(1), true, 15));
    });

    it("switches off at once, before the server answers, and puts it back on a failure", async () => {
        api.rules.mockResolvedValue([assignment(1, {BlocksEnabled: true, BlocksNow: true})]);
        api.rows.mockResolvedValue([]);
        let fail: (reason: unknown) => void = () => {};
        api.blocks.mockImplementation(() => new Promise((_, reject) => {fail = reject;}));
        renderPanel(undefined, "rules");
        fireEvent.click(await screen.findByRole("switch", {name: "Блокує"}));
        await waitFor(() => expect((screen.getByRole("switch", {name: "Блокує"}) as HTMLInputElement).checked).toBe(false));
        expect(api.blocks).toHaveBeenCalledWith(id(1), FORM, id(1), false, 0);
        fail(new ManageApiError(500));
        await waitFor(() => expect((screen.getByRole("switch", {name: "Блокує"}) as HTMLInputElement).checked).toBe(true));
    });
});

describe("a new rule", () => {
    it("needs the deadline when it holds from it, and sends the rule with its audience by an answer", async () => {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([]);
        api.create.mockResolvedValue(undefined);
        renderPanel(undefined, "rules");
        fireEvent.click(await screen.findByRole("button", {name: "Нова умова"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.keyDown(within(dialog).getByRole("button", {name: "Кому"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "За відповіддю"}));
        await waitFor(() => expect((within(dialog).getByRole("button", {name: "Питання реєстрації"}) as HTMLButtonElement).disabled).toBe(false));
        fireEvent.keyDown(within(dialog).getByRole("button", {name: "Питання реєстрації"}), {key: "Enter"});
        expect(screen.queryByRole("menuitemradio", {name: "Документ"})).toBeNull();
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Вік"}));
        expect(within(dialog).queryByRole("checkbox", {name: "Відповіді"})).toBeNull();
        expect(within(dialog).queryByRole("checkbox", {name: "Стенди"})).toBeNull();
        fireEvent.click(within(dialog).getByRole("checkbox", {name: "Завдання"}));
        fireEvent.change(within(dialog).getByLabelText("Значення"), {target: {value: " 17 "}});
        fireEvent.click(within(dialog).getByRole("radio", {name: "Перевіряє організатор"}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        // The event runs: holding the tasks is confirmed first.
        expect(api.create).not.toHaveBeenCalled();
        const sure = await screen.findByRole("alertdialog", {name: "Закрити завдання?", hidden: true});
        fireEvent.click(within(sure).getByRole("button", {name: "Увімкнути", hidden: true}));
        await waitFor(() => expect(api.create).toHaveBeenCalled());
        expect(api.create.mock.calls[0][2]).toMatchObject({IncludeFuture: true, Enabled: true, Rule: {Trigger: "manual", Gates: ["challenge.view"], Review: "organiser", Subject: "person", Audience: {kind: "by_answer", answer: {key: "age", op: "equals", value: "17"}}}});
    });
});

describe("the moment of a new rule", () => {
    async function openDialog(registration: number) {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([]);
        api.create.mockResolvedValue(undefined);
        renderPanel(undefined, "rules", registration);
        fireEvent.click(await screen.findByRole("button", {name: "Нова умова"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.keyDown(within(dialog).getByRole("button", {name: "Коли"}), {key: "Enter"});
        return dialog;
    }
    const options = () => screen.getAllByRole("menuitemradio").map(item => item.textContent);

    it("offers only the triggers that can happen: an open registration has no application", async () => {
        await openDialog(2);
        expect(options()).toEqual(["Вручну", "Після реєстрації", "У час", "Після завершення заходу"]);
    });

    it("offers the application and the approval when the registration is with approval", async () => {
        await openDialog(1);
        expect(options()).toEqual(["Вручну", "Після заявки", "Після схвалення", "У час", "Після завершення заходу"]);
    });

    it("asks about those who are already there only for a signal trigger, on by default, and sends the choice", async () => {
        const dialog = await openDialog(1);
        fireEvent.click(screen.getByRole("menuitemradio", {name: "Після заявки"}));
        expect(within(dialog).queryByRole("checkbox", {name: "Також для тих, хто прийде пізніше"})).toBeNull();
        const box = within(dialog).getByRole("checkbox", {name: "Видати й тим, хто вже подав заявку"}) as HTMLInputElement;
        expect(box.checked).toBe(true);
        fireEvent.click(box);
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        await waitFor(() => expect(api.create).toHaveBeenCalled());
        expect(api.create.mock.calls[0][2]).toMatchObject({Rule: {Trigger: "registration_approval_submitted"}, IncludeFuture: true, ForExisting: false});
    });

    it("shows it only for a signal trigger and does not send it for a trigger that has nobody to catch up", async () => {
        const dialog = await openDialog(2);
        fireEvent.click(screen.getByRole("menuitemradio", {name: "Після реєстрації"}));
        expect(within(dialog).getByRole("checkbox", {name: "Видати й тим, хто вже зареєстрований"})).toBeTruthy();
        fireEvent.keyDown(within(dialog).getByRole("button", {name: "Коли"}), {key: "Enter"});
        fireEvent.click(screen.getByRole("menuitemradio", {name: "Вручну"}));
        expect(within(dialog).queryByRole("checkbox", {name: /Видати й тим/})).toBeNull();
        expect(within(dialog).getByRole("checkbox", {name: "Також для тих, хто прийде пізніше"})).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        await waitFor(() => expect(api.create).toHaveBeenCalled());
        expect(api.create.mock.calls[0][2]).not.toHaveProperty("ForExisting");
    });
});

describe("a refused rule", () => {
    async function refuse(context: Record<string, unknown>) {
        api.rules.mockResolvedValue([]);
        api.rows.mockResolvedValue([]);
        api.create.mockRejectedValue(new ManageApiError(422, 1335, undefined, context));
        renderPanel(undefined, "rules");
        fireEvent.click(await screen.findByRole("button", {name: "Нова умова"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        await waitFor(() => expect(api.create).toHaveBeenCalled());
        return dialog;
    }

    it("puts the text of a known reason beside its field", async () => {
        const dialog = await refuse({field: "Audience", reason: "audience_threshold_required"});
        expect(await within(dialog).findByText("Вкажіть ціле число від 1.")).toBeTruthy();
        expect(within(dialog).queryByText("Не вдалося додати правило")).toBeNull();
        // The select of the audience says it is refused and is tied to the text.
        const who = within(dialog).getByRole("button", {name: "Кому"});
        expect(who.getAttribute("aria-invalid")).toBe("true");
        expect(who.getAttribute("aria-describedby")?.split(" ")).toContain("rule-audience-error");
        // The refusal goes away when the audience changes.
        fireEvent.keyDown(who, {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Усі капітани"}));
        await waitFor(() => expect(within(dialog).queryByText("Вкажіть ціле число від 1.")).toBeNull());
        expect(within(dialog).getByRole("button", {name: "Кому"}).getAttribute("aria-invalid")).toBeNull();
    });

    it("gives a reason it does not know as the text of the form", async () => {
        const dialog = await refuse({field: "Trigger", reason: "something_new"});
        expect(await within(dialog).findByRole("alert")).toBeTruthy();
        expect(within(dialog).queryByText("Вкажіть ціле число від 1.")).toBeNull();
    });
});

describe("reminders and deleting a rule", () => {
    const withDeadline = {Deadline: "2026-12-30T10:00:00Z", AfterDeadline: "mark"};
    it("offers «Нагадати» only where somebody has not answered, and says how many were reminded", async () => {
        api.rules.mockResolvedValue([assignment(1)]);
        api.rows.mockResolvedValue([delivery(11, "pending")]);
        api.remindNow.mockResolvedValueOnce(3).mockResolvedValueOnce(0);
        renderPanel(undefined, "rules");
        fireEvent.keyDown(await screen.findByRole("button", {name: /Дії з умовою/}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Нагадати"}));
        await waitFor(() => expect(api.remindNow).toHaveBeenCalledWith(id(1), FORM, id(1)));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith("Нагадано: 3"));
        fireEvent.keyDown(screen.getByRole("button", {name: /Дії з умовою/}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Нагадати"}));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith("Усім уже нагадали"));
        cleanup();
        api.rows.mockResolvedValue([delivery(11, "accepted")]);
        renderPanel(undefined, "rules");
        fireEvent.keyDown(await screen.findByRole("button", {name: /Дії з умовою/}), {key: "Enter"});
        await screen.findByRole("menuitem", {name: "Видалити"});
        expect(screen.queryByRole("menuitem", {name: "Нагадати"})).toBeNull();
    });

    it("deletes a rule after a confirmation that says the answers stay", async () => {
        api.rules.mockResolvedValue([assignment(1)]);
        api.rows.mockResolvedValue([]);
        api.del.mockResolvedValue(undefined);
        renderPanel(undefined, "rules");
        fireEvent.keyDown(await screen.findByRole("button", {name: /Дії з умовою/}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Видалити"}));
        expect(await screen.findByText(/Відповіді залишаться/)).toBeTruthy();
        expect(api.del).not.toHaveBeenCalled();
        fireEvent.click(screen.getAllByRole("button", {name: "Видалити"}).at(-1)!);
        await waitFor(() => expect(api.del).toHaveBeenCalledWith(id(1), FORM, id(1)));
        await waitFor(() => expect(screen.queryByRole("button", {name: /Дії з умовою/})).toBeNull());
    });

    it("shows the switch of reminders only for a rule with a deadline, at once and put back on a refusal", async () => {
        api.rules.mockResolvedValue([assignment(1), assignment(2, {}, withDeadline)]);
        api.rows.mockResolvedValue([]);
        let fail: (reason: unknown) => void = () => {};
        api.remindSwitch.mockImplementation(() => new Promise((_, reject) => {fail = reject;}));
        renderPanel(undefined, "rules");
        const switches = await screen.findAllByRole("switch", {name: "Нагадувати"});
        expect(switches).toHaveLength(1);
        fireEvent.click(switches[0]);
        await waitFor(() => expect((screen.getByRole("switch", {name: "Нагадувати"}) as HTMLInputElement).checked).toBe(true));
        expect(api.remindSwitch).toHaveBeenCalledWith(id(1), FORM, id(2), true);
        fail(new ManageApiError(400, 1333));
        await waitFor(() => expect((screen.getByRole("switch", {name: "Нагадувати"}) as HTMLInputElement).checked).toBe(false));
    });
});
