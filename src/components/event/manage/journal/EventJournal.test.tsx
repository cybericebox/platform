// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {journalEntrySchema, journalQueryParams, emptyJournalFilters} from "@/api/manageJournal";

const api = vi.hoisted(() => ({journal: vi.fn()}));
vi.mock("@/api/manageJournal", async importOriginal => ({...await importOriginal<typeof import("@/api/manageJournal")>(), getEventJournal: (...args: unknown[]) => api.journal(...args)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true})}));

const {EventJournal} = await import("./EventJournal");
const {changeText, factValue, journalChanges} = await import("./journalModel");

afterEach(() => { cleanup(); api.journal.mockReset(); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entry = (n: number, over: Record<string, unknown> = {}) => journalEntrySchema.parse({ID: ID(n), At: "2026-10-01T10:00:00Z", ActorID: ID(900), ActorName: "Марія", Action: "team.hidden_changed", ObjectType: "team", ObjectID: ID(5), ObjectLabel: "Сьома зміна", Before: {hidden: false}, After: {hidden: true}, Reason: "Тестова команда", ...over});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><EventJournal /></QueryClientProvider>);

describe("EventJournal", () => {
    it("shows who, what and was → became, and the reason", async () => {
        api.journal.mockResolvedValue({Items: [entry(1)], NextCursor: null});
        mount();
        expect(await screen.findByText("Змінено видимість команди")).toBeTruthy();
        expect(screen.getByText("Марія")).toBeTruthy();
        expect(screen.getByText("Сьома зміна")).toBeTruthy();
        expect(screen.getByText("приховано: ні → так")).toBeTruthy();
        expect(screen.getByText("Причина: Тестова команда")).toBeTruthy();
    });
    it("names the platform for a change nobody made, and shows an action the catalog does not know as it is", async () => {
        api.journal.mockResolvedValue({Items: [entry(2, {ActorID: null, ActorName: "", Action: "team.brand_new", Before: {}, After: {}, Reason: ""})], NextCursor: null});
        mount();
        expect(await screen.findByText("team.brand_new")).toBeTruthy();
        expect(screen.getByText("Платформа")).toBeTruthy();
    });
    it("reads the next page by its cursor", async () => {
        api.journal.mockResolvedValueOnce({Items: [entry(1)], NextCursor: ID(1)}).mockResolvedValueOnce({Items: [entry(2, {Action: "team.created", Before: {}, After: {formed: false}})], NextCursor: null});
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Показати ще"}));
        expect(await screen.findByText("Команду створено")).toBeTruthy();
        expect(api.journal).toHaveBeenLastCalledWith("e1", expect.anything(), ID(1));
        expect(screen.queryByRole("button", {name: "Показати ще"})).toBeNull();
    });
    it("filters by a group of actions", async () => {
        api.journal.mockResolvedValue({Items: [entry(1)], NextCursor: null});
        mount();
        await screen.findByText("Марія");
        fireEvent.pointerDown(screen.getByRole("button", {name: "Що"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Команди"}));
        await waitFor(() => expect(api.journal).toHaveBeenLastCalledWith("e1", expect.objectContaining({group: "team"}), null));
    });
    it("opens already narrowed by the address filters", async () => {
        api.journal.mockResolvedValue({Items: [entry(1)], NextCursor: null});
        render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><EventJournal initial={{objectType: "participant", objectID: ID(5)}} /></QueryClientProvider>);
        await screen.findByText("Марія");
        expect(api.journal).toHaveBeenCalledWith("e1", expect.objectContaining({objectType: "participant", objectID: ID(5)}), null);
    });
    it("says the log is empty, quietly", async () => {
        api.journal.mockResolvedValue({Items: [], NextCursor: null});
        mount();
        expect(await screen.findByText("Записів ще немає")).toBeTruthy();
    });
});

describe("the journal model", () => {
    it("lists only the facts that differ, and a fact that only the new state has as set", () => {
        const changes = journalChanges({Before: {hidden: false, role: 1}, After: {hidden: false, role: 2, title: "A"}});
        expect(changes.map(change => change.key)).toEqual(["role", "title"]);
        expect(changeText(changes[0])).toBe("роль: 1 → 2");
        expect(changeText(changes[1])).toBe("назва: A");
    });
    it("says a code of a closed list in words", () => {
        expect(changeText(journalChanges({Before: {decision: "automatic"}, After: {decision: "rejected"}})[0])).toBe("рішення: автоматично → повернуто");
    });
    it("shows flags, times, ids and lists short", () => {
        expect(factValue(true)).toBe("так");
        expect(factValue(null)).toBe("—");
        expect(factValue(ID(77))).toBe("00000000");
        expect(factValue(["a", "b"])).toBe("a, b");
    });
    it("sends the filters the server knows", () => {
        const params = journalQueryParams({...emptyJournalFilters, actorID: ID(9), group: "team", objectType: "team", objectID: ID(5)}, ID(1), 50);
        expect(Object.fromEntries(params)).toMatchObject({pageSize: "50", actorId: ID(9), action: "team", objectType: "team", objectId: ID(5), cursor: ID(1)});
    });
});
