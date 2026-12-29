// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const finish = vi.hoisted(() => ({value: "2026-05-03T08:00:00Z" as string | null}));
const server = vi.hoisted(() => ({get: vi.fn(), put: vi.fn(), canManage: true}));
vi.mock("next/navigation", () => ({usePathname: () => "/manage/results/visibility", useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "3f1c2d4e-0000-4000-8000-000000000001", Name: "CTF", Participation: 0, StartTime: "2026-05-01T08:00:00Z", FinishTime: finish.value, LogoURL: null}, canManage: server.canManage})}));
vi.mock("@/api/manageResults", async original => ({
    ...(await original() as object),
    getResultsSettings: server.get,
    putResultsSettings: server.put,
}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import ResultsSettingsPage from "./page";
import {ManualDraftProvider} from "@/components/event/manage/manualDraft";
import {manualDraftKey} from "@/utils/storageKeys";

HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {this.open = true;};
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {this.open = false;};

function renderPage(persistedDraft = false) {
    const page = <ResultsSettingsPage />;
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{persistedDraft
        ? <ManualDraftProvider userID="manager-1" eventID="3f1c2d4e-0000-4000-8000-000000000001">{page}</ManualDraftProvider> : page}</QueryClientProvider>);
}

const settings = {ScoreboardVisibility: 1, FreezeEnabled: true, FreezeMinutes: 30, FreezeStartMode: "before_finish", FreezeAt: null, FreezeEndMode: "at_finish", FreezeBannerText: "", FreezeBannerLevel: "warning", LiveFreeze: true, ChartEnabled: true, ChartTeams: 5, RowsLimit: null, ResultsDetail: "full", ShowOwnPoints: true, SolvesVisibility: "names", ShowLastAnswer: true};

const ending = (label: string) => screen.getByRole("radio", {name: new RegExp("^" + label)}) as HTMLInputElement;
const closeBanner = () => fireEvent.click(screen.getByRole("button", {name: "Готово"}));
const openBanner = async () => fireEvent.click(await screen.findByRole("button", {name: "Банер…"}));
const chooseEnding = async (label: string) => {await screen.findByRole("radiogroup", {name: "Коли відкрити підсумки"}); fireEvent.click(ending(label));};

describe("Results settings, saving without blinking", () => {
    beforeEach(() => {window.sessionStorage.clear(); server.canManage = true; server.get.mockResolvedValue(settings);});
    afterEach(() => {cleanup(); server.get.mockReset(); server.put.mockReset();});

    it("defaults legacy settings to automatic, keeps a manual choice while freeze controls are hidden, and saves its mode", async () => {
        server.get.mockResolvedValue({...settings, FreezeEndMode: undefined});
        server.put.mockImplementation(async (_id, value) => value);
        renderPage();
        await screen.findByRole("radiogroup", {name: "Коли відкрити підсумки"});
        expect(ending("Після фінішу").checked).toBe(true);
        await chooseEnding("Вручну");
        expect(ending("Вручну").checked).toBe(true);
        expect(server.put).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("switch", {name: "Заморожувати рейтинг перед фіналом"}));
        expect(screen.queryByRole("radiogroup", {name: "Коли відкрити підсумки"})).toBeNull();
        fireEvent.click(screen.getByRole("switch", {name: "Заморожувати рейтинг перед фіналом"}));
        expect(ending("Вручну").checked).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith("3f1c2d4e-0000-4000-8000-000000000001", {...settings, FreezeEndMode: "manual"}));
    });

    it("keeps mode and dependent controls editable during save and preserves a newer mode choice", async () => {
        let finish!: (value: unknown) => void;
        server.put.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
        renderPage();
        await chooseEnding("Вручну");
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(1));
        expect(ending("Вручну").disabled).toBe(false);
        expect((screen.getByRole("spinbutton", {name: "Хвилин"}) as HTMLInputElement).disabled).toBe(false);
        await chooseEnding("Після фінішу");
        expect(ending("Після фінішу").checked).toBe(true);
        await act(async () => {finish({...settings, FreezeEndMode: "manual"});});
        expect(ending("Після фінішу").checked).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith("3f1c2d4e-0000-4000-8000-000000000001", settings));
    });

    it("shows the saved manual mode without permitting read-only staff to change it", async () => {
        server.canManage = false;
        server.get.mockResolvedValue({...settings, FreezeEndMode: "manual"});
        renderPage();
        await screen.findByRole("radiogroup", {name: "Коли відкрити підсумки"});
        expect(ending("Вручну").checked).toBe(true);
        expect(ending("Вручну").disabled).toBe(true);
    });

    it("keeps authored text and style while a save preserves newer edits and the manual mode", async () => {
        server.get.mockResolvedValue({...settings, FreezeEndMode: "manual"});
        let finish!: (value: unknown) => void;
        server.put.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
        renderPage();
        await openBanner();
        const text = await screen.findByRole("textbox", {name: "Текст банера"}) as HTMLTextAreaElement;
        fireEvent.change(text, {target: {value: "До церемонії <em>нагородження</em>"}});
        fireEvent.pointerDown(screen.getByRole("button", {name: "Стиль банера"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Важливо"}));
        closeBanner();
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith("3f1c2d4e-0000-4000-8000-000000000001", {...settings, FreezeEndMode: "manual", FreezeBannerText: text.value, FreezeBannerLevel: "critical"}));
        await openBanner();
        const reopened = screen.getByRole("textbox", {name: "Текст банера"}) as HTMLTextAreaElement;
        expect(reopened.disabled).toBe(false);
        expect((screen.getByRole("button", {name: "Стиль банера"}) as HTMLButtonElement).disabled).toBe(false);
        fireEvent.change(reopened, {target: {value: "Нове повідомлення"}});
        await act(async () => {finish({...settings, FreezeEndMode: "manual", FreezeBannerText: "До церемонії <em>нагородження</em>", FreezeBannerLevel: "critical"});});
        expect(reopened.value).toBe("Нове повідомлення");
        fireEvent.change(reopened, {target: {value: "   "}});
        closeBanner();
        expect(ending("Вручну").checked).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith("3f1c2d4e-0000-4000-8000-000000000001", {...settings, FreezeEndMode: "manual", FreezeBannerText: "", FreezeBannerLevel: "critical"}));
    });

    it("validates the banner beside its field using the 280-character Unicode limit", async () => {
        renderPage();
        await openBanner();
        const text = await screen.findByRole("textbox", {name: "Текст банера"}) as HTMLTextAreaElement;
        fireEvent.change(text, {target: {value: "🧊".repeat(281)}});
        expect(text.value).toBe("🧊".repeat(281));
        expect(text.getAttribute("aria-invalid")).toBe("true");
        expect(text.getAttribute("aria-describedby")).toContain("results-freeze-banner-error");
        expect(screen.getByText("Не більше 280 символів.").id).toBe("results-freeze-banner-error");
        closeBanner();
        expect((screen.getByRole("button", {name: "Зберегти"}) as HTMLButtonElement).disabled).toBe(true);
        await openBanner();
        const again = screen.getByRole("textbox", {name: "Текст банера"}) as HTMLTextAreaElement;
        fireEvent.change(again, {target: {value: "🧊".repeat(280)}});
        expect(again.getAttribute("aria-invalid")).not.toBe("true");
        closeBanner();
        expect((screen.getByRole("button", {name: "Зберегти"}) as HTMLButtonElement).disabled).toBe(false);
    });

    it.each([
        {serverFields: {}, expected: {FreezeEndMode: "at_finish", FreezeBannerText: "", FreezeBannerLevel: "warning"}},
        {serverFields: {FreezeEndMode: "manual", FreezeBannerText: "Дочекайтеся нагородження", FreezeBannerLevel: "critical"}, expected: {FreezeEndMode: "manual", FreezeBannerText: "Дочекайтеся нагородження", FreezeBannerLevel: "critical"}},
    ])("restores an older draft without losing server freeze settings: $expected.FreezeEndMode", async ({serverFields, expected}) => {
        const legacy = {ScoreboardVisibility: 1, FreezeEnabled: true, FreezeMinutes: 20, FreezeStartMode: "before_finish", FreezeAt: null, LiveFreeze: true, ChartEnabled: true, ChartTeams: 5, RowsLimit: null};
        server.get.mockResolvedValue({...legacy, ...serverFields});
        server.put.mockImplementation(async (_eventID, input) => input);
        const eventID = "3f1c2d4e-0000-4000-8000-000000000001";
        window.sessionStorage.setItem(manualDraftKey("manager-1", eventID, "/manage/results/visibility", "results"), JSON.stringify({version: 1, dirty: true, value: {eventID, value: {...legacy, FreezeMinutes: 15}}}));
        renderPage(true);
        await openBanner();
        const text = await screen.findByRole("textbox", {name: "Текст банера"}) as HTMLTextAreaElement;
        expect(text.value).toBe(expected.FreezeBannerText);
        closeBanner();
        expect(ending(expected.FreezeEndMode === "manual" ? "Вручну" : "Після фінішу").checked).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(eventID, {...legacy, FreezeMinutes: 15, ...expected}));
    });

    it("only the save button is busy while a save is pending; every field stays enabled and a newer edit survives the answer", async () => {
        let finish: (value: unknown) => void = () => undefined;
        server.put.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
        renderPage();
        const minutes = await screen.findByRole("spinbutton", {name: "Хвилин"}) as HTMLInputElement;
        fireEvent.change(minutes, {target: {value: "20"}});
        fireEvent.click(await screen.findByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(1));
        expect(minutes.disabled).toBe(false);
        expect((screen.getAllByRole("switch") as HTMLElement[]).every(control => !control.hasAttribute("disabled"))).toBe(true);
        fireEvent.change(minutes, {target: {value: "25"}});
        finish({ScoreboardVisibility: 1, FreezeEnabled: true, FreezeMinutes: 20, ChartEnabled: true, ChartTeams: 5, RowsLimit: null});
        await waitFor(() => expect(minutes.value).toBe("25"));
        expect(await screen.findByRole("button", {name: "Зберегти"})).toBeTruthy();
    });
});

describe("what the page holds", () => {
    beforeEach(() => {window.sessionStorage.clear(); finish.value = "2026-05-03T08:00:00Z"; server.canManage = true; server.get.mockResolvedValue({...settings, FreezeEnabled: false});});
    afterEach(() => {cleanup(); server.get.mockReset(); server.put.mockReset();});
    const save = () => screen.getByRole("button", {name: "Зберегти"}) as HTMLButtonElement;

    it("asks who sees the results, who solved, the last answer and the freeze, and nothing of the table", async () => {
        renderPage();
        await screen.findByRole("radiogroup", {name: "Хто бачить результати"});
        expect(screen.getByRole("radiogroup", {name: "Хто розвʼязав завдання"})).toBeTruthy();
        expect(screen.getByRole("switch", {name: "Остання відповідь"})).toBeTruthy();
        expect(screen.getByRole("switch", {name: "Заморожувати рейтинг перед фіналом"})).toBeTruthy();
        expect(screen.getAllByRole("switch")).toHaveLength(2);
        expect(screen.getAllByRole("radiogroup")).toHaveLength(2);
        expect(screen.queryByRole("table")).toBeNull();
    });

    it("says so when the server did not keep what was sent, and keeps it unsaved", async () => {
        const {ResultsNotSavedError} = await import("@/api/manageResults");
        const {toast} = await import("react-hot-toast");
        server.put.mockRejectedValue(new ResultsNotSavedError(["ShowLastAnswer"]));
        renderPage();
        const last = await screen.findByRole("switch", {name: "Остання відповідь"}) as HTMLInputElement;
        fireEvent.click(last);
        fireEvent.click(save());
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Сервер зберіг не все. Незбережене лишилося на сторінці."));
        expect(last.checked).toBe(false);
        await waitFor(() => expect(save().disabled).toBe(false));
    });

    it("says beside the start that the server refused it", async () => {
        const {ManageApiError} = await import("@/api/manage");
        server.get.mockResolvedValue({...settings, FreezeStartMode: "at_time", FreezeAt: "2026-05-02T10:00:00Z"});
        server.put.mockRejectedValue(new ManageApiError(400, 23917, undefined, {field: "FreezeAt"}));
        renderPage();
        fireEvent.click(await screen.findByRole("switch", {name: "Остання відповідь"}));
        fireEvent.click(save());
        await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Час має бути між початком і фінішем заходу."));
    });

    it("sends back untouched the results settings it no longer shows", async () => {
        const hidden = {RowsLimit: 7, ChartTeams: 3, ChartEnabled: false, ResultsDetail: "totals", ShowOwnPoints: false};
        server.get.mockResolvedValue({...settings, ...hidden});
        server.put.mockImplementation(async (_id, value) => value);
        renderPage();
        fireEvent.click(await screen.findByRole("switch", {name: "Остання відповідь"}));
        fireEvent.click(save());
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({...hidden, ShowLastAnswer: false})));
    });

    it("has nothing unsaved on opening, after a value is put back and after a save", async () => {
        server.put.mockImplementation(async (_id, value) => {server.get.mockResolvedValue(value); return value;});
        renderPage();
        await screen.findByRole("radiogroup", {name: "Хто розвʼязав завдання"});
        expect(save().disabled).toBe(true);
        fireEvent.click(screen.getByRole("radio", {name: "Кількість"}));
        expect(save().disabled).toBe(false);
        fireEvent.click(screen.getByRole("radio", {name: "Хто і коли"}));
        expect(save().disabled).toBe(true);
        expect(window.sessionStorage.length).toBe(0);
        fireEvent.click(screen.getByRole("radio", {name: "Кількість"}));
        fireEvent.click(save());
        await waitFor(() => expect(server.put).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(save().disabled).toBe(true));
        expect(window.sessionStorage.length).toBe(0);
    });

    it("takes a draft that only holds what the server changed since, or a dropped field, for no edit", async () => {
        const eventID = "3f1c2d4e-0000-4000-8000-000000000001";
        window.sessionStorage.setItem(manualDraftKey("manager-1", eventID, "/manage/results/visibility", "results"), JSON.stringify({version: 1, dirty: true, value: {eventID, value: {TeamDetail: "full", SolvesVisibility: "names"}}}));
        renderPage(true);
        await screen.findByRole("radiogroup", {name: "Хто розвʼязав завдання"});
        await waitFor(() => expect(save().disabled).toBe(true));
        const event = new Event("beforeunload", {cancelable: true});
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    it("freezes so long before the finish or at a set moment, and says when", async () => {
        // The line speaks of a freeze still to come.
        finish.value = "2030-05-03T08:00:00Z";
        server.get.mockResolvedValue({...settings, FreezeMinutes: 1500});
        renderPage();
        const hours = await screen.findByRole("spinbutton", {name: "Годин"}) as HTMLInputElement;
        expect(hours.value).toBe("25");
        expect(document.querySelector(".event-vis__line")?.textContent).toContain("за 25 год до фіналу");
        fireEvent.change(screen.getByRole("spinbutton", {name: "Хвилин"}), {target: {value: "30"}});
        expect(document.querySelector(".event-vis__line")?.textContent).toContain("за 25 год 30 хв до фіналу");
        fireEvent.click(screen.getByRole("radio", {name: "У вказаний час"}));
        expect(screen.queryByRole("spinbutton", {name: "Годин"})).toBeNull();
        expect(screen.getByText("Вкажіть дату й час.")).toBeTruthy();
        expect(save().disabled).toBe(true);
    });

    it("keeps the stored start mode of a switched-off freeze on an event without a finish", async () => {
        finish.value = null;
        server.get.mockResolvedValue({...settings, FreezeEnabled: false});
        server.put.mockImplementation(async (_id, value) => value);
        renderPage();
        fireEvent.click(await screen.findByRole("switch", {name: /^Остання відповідь/}));
        fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith("3f1c2d4e-0000-4000-8000-000000000001", {...settings, FreezeEnabled: false, ShowLastAnswer: false}));
        finish.value = "2026-05-03T08:00:00Z";
    });

    it("offers only a set moment to an event without a finish", async () => {
        finish.value = null;
        server.get.mockResolvedValue(settings);
        renderPage();
        const before = await screen.findByRole("radio", {name: "За час до фіналу"}) as HTMLInputElement;
        expect(before.disabled).toBe(true);
        expect((screen.getByRole("radio", {name: "У вказаний час"}) as HTMLInputElement).checked).toBe(true);
        expect(save().disabled).toBe(true);
    });

    it("explains every setting behind its own «?», each option on its line", async () => {
        server.get.mockResolvedValue(settings);
        renderPage();
        await screen.findByRole("radiogroup", {name: "Хто розвʼязав завдання"});
        for (const name of ["Хто розвʼязав завдання", "Остання відповідь", "Заморожування перед фіналом", "Коли заморозити", "Коли відкрити підсумки", "Банер…"]) {
            expect(screen.getByRole("button", {name: `Про поле «${name}»`}), name).toBeTruthy();
        }
        const lines = [...document.querySelectorAll(".ib-tip__paragraph b")].map(node => node.textContent);
        expect(lines).toContain("«Кількість»");
        expect(lines).toContain("«Вручну»");
    });
});
