// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {journalEntrySchema, journalQueryParams, emptyJournalFilters} from "@/api/manageJournal";

const api = vi.hoisted(() => ({journal: vi.fn()}));
vi.mock("@/api/manageJournal", async importOriginal => ({...await importOriginal<typeof import("@/api/manageJournal")>(), getEventJournal: (...args: unknown[]) => api.journal(...args)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Participation: 1}, canManage: true, canExport: true})}));

const {EventJournal} = await import("./EventJournal");
const {changeText, journalChanges} = await import("./journalModel");

afterEach(() => { cleanup(); api.journal.mockReset(); window.history.replaceState({}, "", "/manage/journal"); });
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({push: vi.fn(), replace: vi.fn()}), usePathname: () => "/manage/journal"}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => Promise.resolve(null), putTablePrefs: vi.fn(), deleteTablePrefs: vi.fn()}));

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entry = (n: number, over: Record<string, unknown> = {}) => journalEntrySchema.parse({ID: ID(n), At: "2026-10-01T10:00:00Z", ActorID: ID(900), ActorName: "Марія", Action: "team.hidden_changed", ObjectType: "team", ObjectID: ID(5), ObjectLabel: "Сьома зміна", Before: {hidden: false}, After: {hidden: true}, Reason: "Тестова команда", ...over});
const mount = (initial = {}) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><EventJournal initial={initial} /></QueryClientProvider>);

const page = (items: unknown[], over: Record<string, unknown> = {}) => ({Items: items, NextCursor: null, Labels: {}, Actors: [], Total: items.length, ...over});
const lastCall = () => api.journal.mock.calls.at(-1)!;

describe("EventJournal", () => {
    it("shows who, what and was → became, and the reason", async () => {
        api.journal.mockResolvedValue(page([entry(1)]));
        mount();
        expect(await screen.findByText("Змінено видимість команди")).toBeTruthy();
        expect(screen.getByText("Марія")).toBeTruthy();
        expect(screen.getByText("Сьома зміна")).toBeTruthy();
        expect(screen.getByText("Приховано: ні → так")).toBeTruthy();
        expect(screen.getByText("Причина: Тестова команда")).toBeTruthy();
    });
    it("names the platform for a change nobody made, and shows an action the catalog does not know as it is", async () => {
        api.journal.mockResolvedValue(page([entry(2, {ActorID: null, ActorName: "", Action: "team.brand_new", Before: {}, After: {}, Reason: ""})]));
        mount();
        expect(await screen.findByText("team.brand_new")).toBeTruthy();
        expect(screen.getByText("Платформа")).toBeTruthy();
    });
    const rows = () => page([entry(1)], {Total: 120, NextCursor: ID(50)});

    it("reads by cursors with Back and Next, keeps the place in the address and returns to the first page on a new order", async () => {
        api.journal.mockImplementation((_id, _filters, cursor) => Promise.resolve(cursor ? page([entry(2)], {Total: null}) : rows()));
        mount();
        await screen.findByText("Марія");
        expect(lastCall()).toEqual(["e1", expect.objectContaining({oldestFirst: false}), null, 50]);
        expect(screen.queryByText(/^Сторінка/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(lastCall()[2]).toBe(ID(50)));
        expect(new URLSearchParams(window.location.search).get("at")).toBe(ID(50));
        // the total came with the first page and stays
        expect(screen.getByText("Усього: 120")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: /^Час/}));
        await waitFor(() => expect(lastCall()).toEqual(["e1", expect.objectContaining({oldestFirst: true}), null, 50]));
        expect(new URLSearchParams(window.location.search).get("at")).toBeNull();
    });
    it("opens the page of the address and walks back to the one before it", async () => {
        window.history.replaceState({}, "", `/manage/journal?page=3&at=${ID(70)}`);
        api.journal.mockImplementation((_id, _filters, cursor) => Promise.resolve(cursor === ID(70) ? page([entry(3)], {Total: null}) : cursor ? page([entry(2)], {Total: null, NextCursor: ID(70)}) : rows()));
        mount();
        await screen.findByText("Марія");
        expect(await screen.findByText("Усього: 120")).toBeTruthy();
        expect(api.journal.mock.calls.some(call => call[2] === ID(70))).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Назад"}));
        await waitFor(() => expect(new URLSearchParams(window.location.search).get("at")).toBe(ID(50)));
        expect(new URLSearchParams(window.location.search).get("page")).toBe("2");
    });
    it("searches on the server", async () => {
        api.journal.mockResolvedValue(page([entry(1)]));
        mount();
        await screen.findByText("Марія");
        fireEvent.change(screen.getByRole("searchbox", {name: "Пошук у журналі"}), {target: {value: " команда "}});
        await waitFor(() => expect(lastCall()[1]).toMatchObject({search: "команда"}));
    });
    it("asks the server for what the filters of the address say: a person, a group of actions, whole days", async () => {
        window.history.replaceState({}, "", `/manage/journal?f.who=in:${ID(9)}&f.action=in:team,staff&f.at=between:2026-10-01,2026-10-02`);
        api.journal.mockResolvedValue(page([entry(1)], {Actors: [{ID: ID(9), Name: "Тарас"}]}));
        mount();
        await screen.findByText("Марія");
        expect(lastCall()[1]).toMatchObject({actorIDs: [ID(9)], groups: ["team", "staff"], from: "2026-10-01T00:00", to: "2026-10-02T23:59"});
        window.history.replaceState({}, "", "/manage/journal");
    });
    it("opens narrowed by what the address named and shows everything on request", async () => {
        api.journal.mockResolvedValue(page([entry(1)]));
        mount({objectType: "participant", objectID: ID(5)});
        await screen.findByText("Марія");
        expect(lastCall()[1]).toMatchObject({objectType: "participant", objectID: ID(5)});
        fireEvent.click(screen.getByRole("button", {name: "Показати всі"}));
        await waitFor(() => expect(lastCall()[1]).toMatchObject({objectType: null, objectID: null}));
        expect(screen.queryByRole("button", {name: "Показати всі"})).toBeNull();
    });
    it("says the log is empty, quietly", async () => {
        api.journal.mockResolvedValue(page([]));
        mount();
        expect(await screen.findByText(/^Записів ще немає\./)).toBeTruthy();
    });
});

describe("the journal model", () => {
    const text = (before: Record<string, unknown>, after: Record<string, unknown>, labels: Record<string, string> = {}) => journalChanges({Before: before, After: after}).map(change => changeText(change, labels));
    it("lists only the facts that differ, in words, and a fact that only the new state has as set", () => {
        expect(text({hidden: false, title: "A"}, {hidden: false, title: "B", enabled: true})).toEqual(["Назва: A → B", "Увімкнено: так"]);
    });
    it("says a code of a closed list in words, and leaves out «nothing was set» before it", () => {
        expect(text({decision: "automatic"}, {decision: "rejected"})).toEqual(["Рішення: не зараховано"]);
        expect(text({decision: "rejected"}, {decision: "automatic"})).toEqual(["Рішення: не зараховано → як перевірила система"]);
        expect(text({open_mode: 0}, {open_mode: 1})).toEqual(["Відкривається: разом із частиною → о визначеному часі"]);
        expect(text({finish_at: "2026-10-01T10:00:00Z"}, {finish_at: "2026-10-01T11:00:00Z"})[0]).toMatch(/^Завершення: /);
    });
    it("never shows a code it does not know raw: it says changed", () => {
        expect(text({decision: "automatic"}, {decision: "brand_new"})).toEqual(["Рішення: змінено"]);
        expect(text({role: 1}, {role: 7})).toEqual(["Роль: змінено"]);
        expect(text({mode: 0}, {mode: 1})).toEqual(["Режим: змінено"]);
        // The same name in an entry about scoring is said in words.
        expect(text({mode: 0, min_percent: 20}, {mode: 1, min_percent: 20})).toEqual(["Спосіб оцінювання: фіксовані бали → динамічне за кількістю розвʼязань"]);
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
        const params = journalQueryParams({...emptyJournalFilters, search: " blue ", actorIDs: [ID(9), ID(8)], groups: ["team", "staff"], oldestFirst: true, objectType: "team", objectID: ID(5)}, ID(1), 50);
        expect(params.getAll("actorId")).toEqual([ID(9), ID(8)]);
        expect(params.getAll("action")).toEqual(["team", "staff"]);
        expect(Object.fromEntries(params)).toMatchObject({pageSize: "50", q: "blue", sortDir: "asc", objectType: "team", objectId: ID(5), cursor: ID(1)});
    });
});
