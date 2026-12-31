// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {staffListSchema} from "@/api/manageStaff";
import {registerSecondFactorNeeded} from "@/lib/secondFactorNeeded";
import {ManagerContext} from "@/components/event/manage/managerContext";

const api = vi.hoisted(() => ({list: vi.fn(), add: vi.fn(), until: vi.fn(), remove: vi.fn(), pass: vi.fn(), toast: vi.fn()}));
// the column choice is kept only with functional consent
vi.mock("@/utils/consent", async importOriginal => ({...await importOriginal<typeof import("@/utils/consent")>(), functionalAllowed: () => true}));
vi.mock("@ui/people/lookup", async importOriginal => ({...await importOriginal<typeof import("@ui/people/lookup")>(), lookupPeople: async (text: string) => text === "Іва" ? [{ID: "u-7", FirstName: "Іван", LastName: "Франко", EmailHint: "iv…@x.test"}] : []}));
vi.mock("react-hot-toast", () => ({toast: {error: api.toast, success: api.toast}}));
vi.mock("@/api/manageStaff", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/manageStaff")>(),
    getStaff: (...a: unknown[]) => api.list(...a), addStaff: (...a: unknown[]) => api.add(...a),
    changeStaffUntil: (...a: unknown[]) => api.until(...a), removeStaff: (...a: unknown[]) => api.remove(...a), passHead: (...a: unknown[]) => api.pass(...a),
}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true, keys: undefined})}));

const {StaffPage} = await import("./StaffPage");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); Object.values(api).forEach(mock => mock.mockReset()); window.localStorage.clear(); window.history.replaceState(null, "", "/");});

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, extra: Record<string, unknown>) => ({ID: ID(n), Kind: "person", UserID: ID(100 + n), Email: "", FirstName: "", LastName: "", Role: "event_jury", Until: null, GrantedAt: "2026-12-01T10:00:00Z",
    Expired: false, Pending: false, Mailed: false, Effect: "now", Removable: true, ChangeUntil: true, Self: false, ...extra});
const owner = row(1, {Email: "owner@x.test", FirstName: "Олена", LastName: "К", Role: "event_owner", Removable: false, ChangeUntil: false});
const jury = row(2, {Email: "ivan@x.test", FirstName: "Іван", LastName: "П", Until: "2027-01-15T10:00:00Z"});
const invited = row(3, {Kind: "invitation", Email: "new@x.test", Pending: true, Mailed: true, ValidUntil: "2026-12-30T10:00:00Z", Effect: "later"});
const unsent = row(4, {Kind: "invitation", Email: "lost@x.test", Pending: true, Mailed: false, ValidUntil: "2026-12-30T10:00:00Z", Effect: "later", Role: "event_analyst"});
const group = row(5, {Kind: "group", UserID: null, GroupID: ID(205), GroupName: "Журі міста", Removable: false, ChangeUntil: false});
const roles = [
    {Role: "event_manager", Grantable: true, Effect: "later"}, {Role: "event_moderator", Grantable: true, Effect: "now"}, {Role: "event_jury", Grantable: true, Effect: "now"},
    {Role: "event_task_author", Grantable: true, Effect: "later"}, {Role: "event_analyst", Grantable: false, Effect: "now"}, {Role: "event_observer", Grantable: true, Effect: "now"},
];
const list = (extra: Record<string, unknown> = {}) => staffListSchema.parse({Mode: "gate", JuryDecides: false, CanChange: true, Roles: roles, Items: [owner, jury, invited, unsent, group], ...extra});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><StaffPage /></QueryClientProvider>);

describe("StaffPage", () => {
    it("searches by name or address, and says so when nothing is found", async () => {
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        const search = screen.getByRole("searchbox", {name: "Пошук за імʼям або поштою"});
        fireEvent.change(search, {target: {value: "ivan@"}});
        await waitFor(() => expect(screen.queryByText("Олена К")).toBeNull());
        expect(screen.getByText("Іван П")).toBeTruthy();
        fireEvent.change(search, {target: {value: "нікого"}});
        expect(await screen.findByText("Нічого не знайдено серед персоналу")).toBeTruthy();
    });
    it("keeps «Додати» when the right waits for a second factor, and says so instead of opening the dialog", async () => {
        const asked = vi.fn();
        const off = registerSecondFactorNeeded(asked);
        api.list.mockResolvedValue(list({CanChange: false, NeedsSecondFactor: true, Roles: roles.map(role => ({...role, Grantable: false}))}));
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Додати"}));
        expect(asked).toHaveBeenCalled();
        expect(screen.queryByRole("dialog")).toBeNull();
        off();
    });
    it("keeps passing the event on and removing a role when they wait for a second factor, and sends nothing", async () => {
        const asked = vi.fn();
        const off = registerSecondFactorNeeded(asked);
        api.list.mockResolvedValue(list({CanChange: false, NeedsSecondFactor: true, Items: [{...owner, Self: true}, {...jury, Removable: false, ChangeUntil: false}]}));
        render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <ManagerContext.Provider value={{event: {} as never, canManage: true, canExport: false, inactive: ["event.owner.replace", "event.staff.revoke"]}}><StaffPage /></ManagerContext.Provider>
        </QueryClientProvider>);
        await screen.findByText("Олена К");
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для Олена К"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Передати захід"}));
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для Іван П"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Прибрати"}));
        expect(asked).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(api.remove).not.toHaveBeenCalled();
        expect(api.pass).not.toHaveBeenCalled();
        off();
    });
    it("sorts by a heading and keeps the chosen columns", async () => {
        api.list.mockResolvedValue(list({Items: [owner, jury]}));
        mount();
        await screen.findByText("Олена К");
        const names = () => screen.getAllByRole("row").slice(1).map(tr => tr.querySelector("strong")!.textContent);
        fireEvent.click(screen.getByRole("button", {name: "Імʼя"}));
        expect(names()).toEqual(["Іван П", "Олена К"]);
        fireEvent.click(screen.getByRole("button", {name: "Колонки"}));
        fireEvent.click(screen.getByRole("checkbox", {name: "Роль"}));
        expect(screen.queryByRole("columnheader", {name: "Роль"})).toBeNull();
        cleanup();
        mount();
        await screen.findByText("Олена К");
        expect(screen.queryByRole("columnheader", {name: "Роль"})).toBeNull();
    });
    it("lets the owner pass the event on, saying they leave the team; an invited address changes nothing", async () => {
        api.list.mockResolvedValue(list({CanTransferHead: true, Items: [{...owner, Self: true}, jury]})); api.pass.mockResolvedValue({Pending: true});
        mount();
        await screen.findByText("Олена К");
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для Олена К"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Передати захід"}));
        const dialog = await screen.findByRole("alertdialog");
        expect(within(dialog).queryByRole("switch")).toBeNull();
        expect(within(dialog).getByText(/owner@x\.test залишить свою команду/)).toBeTruthy();
        fireEvent.change(within(dialog).getByLabelText("Пошта нового власника"), {target: {value: " next@x.test "}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Передати захід"}));
        await waitFor(() => expect(api.pass).toHaveBeenCalledWith("e1", {Email: "next@x.test"}));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith(expect.stringContaining("next@x.test")));
    });
    it("offers passing the event on to nobody but the owner", async () => {
        api.list.mockResolvedValue(list({CanTransferHead: true}));
        mount();
        await screen.findByText("Олена К");
        expect(screen.queryByRole("button", {name: "Дії для Олена К"})).toBeNull();
    });
    it("lists who, the role and the end; an invitation says it was sent or not; a group is a group", async () => {
        api.list.mockResolvedValue(list());
        mount();
        expect(await screen.findByText("Олена К")).toBeTruthy();
        expect(screen.getByText("Власник")).toBeTruthy();
        expect(screen.getByText("Іван П")).toBeTruthy();
        expect(screen.getAllByText("Журі").length).toBeGreaterThan(0);
        expect(screen.getByText("new@x.test")).toBeTruthy();
        expect(screen.getByText("Запрошено")).toBeTruthy();
        expect(screen.getByText("Не надіслано")).toBeTruthy();
        expect(screen.getByText("Журі міста")).toBeTruthy();
        expect(screen.getByText("Група")).toBeTruthy();
    });
    it("says nothing about the jury when it does not decide, and one line when it does", async () => {
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        expect(screen.queryByText("Справи чесної гри вирішує журі.")).toBeNull();
        cleanup();
        api.list.mockResolvedValue(list({JuryDecides: true}));
        mount();
        expect(await screen.findByText("Справи чесної гри вирішує журі.")).toBeTruthy();
    });
    it("never explains modes: the word gate and the mode do not appear on the page", async () => {
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        expect(document.body.textContent).not.toMatch(/gate|keys|compare|режим/i);
    });
    it("sends the letter again from the row of a person who was not written to", async () => {
        api.list.mockResolvedValue(list()); api.add.mockResolvedValue(undefined);
        mount();
        await screen.findByText("lost@x.test");
        fireEvent.click(screen.getByRole("button", {name: "Надіслати ще раз"}));
        await waitFor(() => expect(api.add).toHaveBeenCalledWith("e1", {Email: "lost@x.test", Role: "event_analyst", Until: null}));
    });
    it("offers in «Додати» only the roles that act now and that the caller may give", async () => {
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        fireEvent.click(screen.getByRole("button", {name: "Додати"}));
        const dialog = await screen.findByRole("dialog");
        const trigger = within(dialog).getByRole("button", {name: "Роль"});
        fireEvent.keyDown(trigger, {key: "Enter"});
        // Each option says what the role may do under its name.
        const names = (await screen.findAllByRole("menuitemradio")).map(item => item.querySelector(".whitespace-nowrap")!.textContent);
        expect(names.sort()).toEqual(["Журі", "Модератор", "Спостерігач"].sort());
    });
    it("asks for a valid address beside its field and sends nothing without it", async () => {
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        fireEvent.click(screen.getByRole("button", {name: "Додати"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByRole("textbox", {name: /^Людина/}), {target: {value: "not-an-address"}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        const field = within(dialog).getByRole("textbox", {name: /^Людина/});
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(within(dialog).getByText("Виберіть людину або введіть повну адресу.")).toBeTruthy();
        expect(api.add).not.toHaveBeenCalled();
    });
    it("adds a person and refreshes the list; the word is the same whoever the address belongs to", async () => {
        api.list.mockResolvedValue(list()); api.add.mockResolvedValue(undefined);
        mount();
        await screen.findByText("Олена К");
        fireEvent.click(screen.getByRole("button", {name: "Додати"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByRole("textbox", {name: /^Людина/}), {target: {value: " Judge@X.test "}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        await waitFor(() => expect(api.add).toHaveBeenCalledWith("e1", {Email: "Judge@X.test", Role: "event_moderator", Until: null}));
        await waitFor(() => expect(api.toast).toHaveBeenCalledWith("Додано"));
        await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    });
    it("adds a person chosen from the search by their account, never by the hidden address", async () => {
        api.list.mockResolvedValue(list()); api.add.mockResolvedValue(undefined);
        mount();
        await screen.findByText("Олена К");
        fireEvent.click(screen.getByRole("button", {name: "Додати"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByRole("textbox", {name: /^Людина/}), {target: {value: "Іва"}});
        // the results lie over the dialog, outside its box
        fireEvent.click(await screen.findByRole("button", {name: /Іван Франко/}));
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        await waitFor(() => expect(api.add).toHaveBeenCalledWith("e1", {UserID: "u-7", Role: "event_moderator", Until: null}));
    });
    it("shows a refusal that belongs to the address beside it (a participant cannot become staff)", async () => {
        api.list.mockResolvedValue(list()); api.add.mockRejectedValue(new ManageApiError(409, 3912));
        mount();
        await screen.findByText("Олена К");
        fireEvent.click(screen.getByRole("button", {name: "Додати"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByRole("textbox", {name: /^Людина/}), {target: {value: "player@x.test"}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Додати"}));
        const alert = await within(dialog).findByRole("alert");
        expect(within(dialog).getByRole("textbox", {name: /^Людина/}).getAttribute("aria-describedby")).toBe(alert.id);
        expect(screen.getByRole("dialog")).toBeTruthy();
    });
    it("changes the end of a grant through the menu of its row", async () => {
        api.list.mockResolvedValue(list()); api.until.mockResolvedValue(undefined);
        mount();
        await screen.findByText("Іван П");
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для Іван П"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Змінити термін"}));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(api.until).toHaveBeenCalledWith("e1", ID(2), expect.stringMatching(/^2027-01-15T/)));
    });
    it("removes after a confirmation, and withdraws an invitation under its own word", async () => {
        api.list.mockResolvedValueOnce(list()).mockResolvedValue(list({Items: [owner, invited, unsent, group]})); api.remove.mockResolvedValue(undefined);
        mount();
        await screen.findByText("Іван П");
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для Іван П"}), {key: "Enter"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Прибрати"}));
        const confirm = (await screen.findByText("Прибрати роль?")).closest("dialog") as HTMLElement;
        expect(api.remove).not.toHaveBeenCalled();
        fireEvent.click(within(confirm).getByRole("button", {name: "Прибрати"}));
        await waitFor(() => expect(api.remove).toHaveBeenCalledWith("e1", ID(2)));
        await waitFor(() => expect(screen.queryByText("Іван П")).toBeNull());
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії для new@x.test"}), {key: "Enter"});
        expect(await screen.findByRole("menuitem", {name: "Відкликати"})).toBeTruthy();
    });
    it("has no way to change anything for a reader, and none for a group or the owner", async () => {
        api.list.mockResolvedValue(list({CanChange: false}));
        mount();
        await screen.findByText("Олена К");
        expect(screen.queryByRole("button", {name: "Додати"})).toBeNull();
        expect(screen.queryByRole("button", {name: /^Дії для/})).toBeNull();
        cleanup();
        api.list.mockResolvedValue(list());
        mount();
        await screen.findByText("Олена К");
        expect(screen.queryByRole("button", {name: "Дії для Олена К"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Дії для Журі міста"})).toBeNull();
    });
});
