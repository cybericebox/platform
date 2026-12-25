// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {journalEntrySchema, journalQueryParams, emptyJournalFilters} from "@/api/manageJournal";

const api = vi.hoisted(() => ({journal: vi.fn()}));
vi.mock("@/api/manageJournal", async importOriginal => ({...await importOriginal<typeof import("@/api/manageJournal")>(), getEventJournal: (...args: unknown[]) => api.journal(...args)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true})}));

const {EventJournal} = await import("./EventJournal");
const {changeText, journalChanges} = await import("./journalModel");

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
        expect(screen.getByText("Приховано: ні → так")).toBeTruthy();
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
    it("picks the period in one choice, and names the filters inside", async () => {
        api.journal.mockResolvedValue({Items: [entry(1)], NextCursor: null});
        mount();
        await screen.findByText("Марія");
        expect(screen.getByRole("button", {name: "Період"}).textContent).toBe("Період: весь захід");
        expect(screen.getByRole("button", {name: "Хто"}).textContent).toBe("Хто: усі");
        fireEvent.pointerDown(screen.getByRole("button", {name: "Період"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "сьогодні"}));
        await waitFor(() => expect(api.journal).toHaveBeenLastCalledWith("e1", expect.objectContaining({from: expect.stringMatching(/T00:00$/)}), null));
    });
    it("says the log is empty, quietly", async () => {
        api.journal.mockResolvedValue({Items: [], NextCursor: null});
        mount();
        expect(await screen.findByText(/^Записів ще немає\./)).toBeTruthy();
    });
});

describe("the filters on a phone", () => {
    it("wrap instead of scrolling past the edge of the card", () => {
        const css = readFileSync(resolve(process.cwd(), "src/components/event/manage/journal.css"), "utf8");
        expect(css).not.toMatch(/event-journal__filters[^}]*\{[^}]*(nowrap|overflow-x)/);
        expect(css).toMatch(/\.event-journal__filters\{flex-basis:100%\}/);
    });
});

describe("the journal model", () => {
    const text = (before: Record<string, unknown>, after: Record<string, unknown>, labels: Record<string, string> = {}) => journalChanges({Before: before, After: after}).map(change => changeText(change, labels));
    it("lists only the facts that differ, in words, and a fact that only the new state has as set", () => {
        expect(text({hidden: false, title: "A"}, {hidden: false, title: "B", enabled: true})).toEqual(["Назва: A → B", "Увімкнено: так"]);
    });
    it("says a code of a closed list in words, and leaves out «nothing was set» before it", () => {
        expect(text({decision: "automatic"}, {decision: "rejected"})).toEqual(["Рішення: повернуто"]);
        expect(text({open_mode: 0}, {open_mode: 1})).toEqual(["Відкривається: разом із частиною → о визначеному часі"]);
        expect(text({finish_at: "2026-10-01T10:00:00Z"}, {finish_at: "2026-10-01T11:00:00Z"})[0]).toMatch(/^Завершення: /);
    });
    it("never shows a code it does not know raw: it says changed", () => {
        expect(text({decision: "automatic"}, {decision: "brand_new"})).toEqual(["Рішення: змінено"]);
        expect(text({role: 1}, {role: 7})).toEqual(["Роль: змінено"]);
        expect(text({mode: 0}, {mode: 1})).toEqual(["Режим: змінено"]);
        // The same name in an entry about scoring is said in words.
        expect(text({mode: 0, min_percent: 20}, {mode: 1, min_percent: 20})).toEqual(["Спосіб оцінювання: статичне → динамічне за кількістю розвʼязань"]);
        expect(text({mode: null, min_percent: null}, {mode: 3, min_percent: null})).toEqual(["Спосіб оцінювання: як у заході → динамічне за часом розвʼязання"]);
    });
    it("says the fair play entries in words and leaves out the ids of the log's own rows", () => {
        expect(text({status: "open"}, {status: "decided", outcome: 2, rule: "foreign_flag"})).toEqual(["Стан: відкрито → вирішено", "Результат розгляду: відповідь анульовано", "Підстава: чужий прапор"]);
        expect(text({status: "open"}, {status: "answered", kind: "appeal", report_id: ID(3)})).toEqual(["Стан: відкрито → надано відповідь", "Тип: незгода з рішенням"]);
        expect(text({}, {points: "void", correction_id: ID(4)})).toEqual(["Зараховане: анульовано"]);
        expect(text({points: 100}, {points: 200})).toEqual(["Бали: 100 → 200"]);
        expect(text({role: "none"}, {role: "event_jury"})).toEqual(["Роль: немає → журі"]);
    });
    it("names the moments of a start and an extension in Ukrainian", () => {
        const names = journalChanges({Before: {end_at: "2026-10-01T10:00:00Z"}, After: {end_at: "2026-10-01T11:00:00Z", started_at: "2026-10-01T09:00:00Z"}}).map(change => change.name);
        expect(names).toEqual(["Кінець", "Запущено"]);
    });
    it("names a team by the label of the server, and a deleted one as deleted", () => {
        const a = ID(7), b = ID(8);
        expect(text({team_id: a}, {team_id: b}, {[a]: "Сьома зміна"})).toEqual(["Команда: Сьома зміна → видалена команда"]);
        expect(text({}, {person: ID(9)})).toEqual(["Людина: невідома людина"]);
    });
    it("shows flags and lists short", () => {
        expect(text({}, {enabled: true})).toEqual(["Увімкнено: так"]);
        expect(text({tasks: null}, {tasks: ["a", "b"]})).toEqual(["Завдання: — → a, b"]);
    });
    it("sends the filters the server knows", () => {
        const params = journalQueryParams({...emptyJournalFilters, actorID: ID(9), group: "team", objectType: "team", objectID: ID(5)}, ID(1), 50);
        expect(Object.fromEntries(params)).toMatchObject({pageSize: "50", actorId: ID(9), action: "team", objectType: "team", objectId: ID(5), cursor: ID(1)});
    });
});
