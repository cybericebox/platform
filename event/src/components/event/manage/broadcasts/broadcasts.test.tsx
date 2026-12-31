// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const EVENT_ID = "01a0d498-32b3-7a38-8355-30cc209f56ab";
const manager = vi.hoisted(() => ({canManage: true}));
const router = vi.hoisted(() => ({push: vi.fn(), replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router, useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("../ManagerShell", () => ({useManager: () => ({event: {EventID: EVENT_ID, Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: manager.canManage})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import {BroadcastCompose} from "./BroadcastCompose";
import {broadcastRefreshMs} from "./broadcastModel";
import {BroadcastDetails} from "./BroadcastDetails";
import {BroadcastHistory} from "./BroadcastHistory";
import {composeValidation, emptyDraft} from "./broadcastModel";
import {clearPageCache} from "@/host/lib/pageCache";

beforeEach(() => {clearPageCache(); localStorage.clear();});
beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});

const uuid = (n: number) => `0190c6a4-0000-7000-8000-${String(n).padStart(12, "0")}`;
function broadcast(n: number, patch: Record<string, unknown> = {}) {
    return {
        ID: uuid(n), ScopeEventID: EVENT_ID, EventName: "CTF 2027", CreatedBy: uuid(500), CreatedByName: "Олена Коваленко", Channels: ["email", "in_app"],
        Subject: `Тема ${n}`, Preheader: "", EmailBody: [{type: "divider"}], EmailStyling: {}, InAppTitle: `Заголовок ${n}`, InAppBody: "", InAppLink: "",
        Audience: {Kind: "approved", Roles: [], UserIDs: [], TeamIDs: []}, RecipientCount: 40, SentCount: 38, FailedCount: 2, Status: "done",
        CreatedAt: "2026-09-29T07:30:00Z", FinishedAt: "2026-09-29T07:31:00Z", ...patch,
    };
}

type Call = {method: string; path: string; body: unknown};
function mockServer(routes: (call: Call) => unknown | Response) {
    const calls: Call[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const call: Call = {method: init?.method ?? "GET", path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined};
        calls.push(call);
        const result = routes(call);
        if (result instanceof Response) return result;
        return new Response(JSON.stringify({Status: {Code: 0}, Data: result}), {status: 200});
    }) as typeof fetch;
    return calls;
}

function wrap(node: React.ReactNode) {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{node}</QueryClientProvider>);
}

beforeEach(() => {manager.canManage = true;});
afterEach(() => {cleanup(); router.push.mockClear(); vi.restoreAllMocks();});

describe("Broadcast history", () => {
    it("lists the broadcasts on the panel's own page", async () => {
        const calls = mockServer(() => ({Items: [broadcast(1), broadcast(2, {Channels: ["in_app"], Subject: "", Audience: {Kind: "teams", Roles: [], UserIDs: [], TeamIDs: [uuid(7), uuid(8)]}, Status: "sending"})], Total: 2}));
        wrap(<BroadcastHistory />);
        const table = screen.getByRole("table");
        await within(table).findByRole("link", {name: "Тема 1"});
        expect(within(table).getByText("Лише схвалені учасники")).toBeTruthy();
        expect(within(table).getByRole("link", {name: "Заголовок 2"})).toBeTruthy();
        expect(within(table).getByText("Обрані команди: 2")).toBeTruthy();
        // The panel of an event keeps the author column off.
        expect(within(table).queryByText("Олена Коваленко")).toBeNull();
        expect(within(table).getByRole("link", {name: "Тема 1"}).getAttribute("href")).toBe(`/manage/notifications/broadcasts/${uuid(1)}`);
        expect(screen.getByRole("link", {name: "Надіслати повідомлення"}).getAttribute("href")).toBe("/manage/notifications/broadcasts/new");
        expect(calls.some(call => call.path.includes("page=1") && call.path.includes("sortBy=created"))).toBe(true);
    });

    it("shows the empty and error states inside the table", async () => {
        mockServer(() => ({Items: [], Total: 0}));
        const empty = wrap(<BroadcastHistory />);
        await screen.findByText(/^Розсилок ще не було/);
        empty.unmount();
        clearPageCache();
        mockServer(() => new Response("{}", {status: 500}));
        wrap(<BroadcastHistory />);
        expect(await screen.findByText("Не вдалося завантажити розсилки")).toBeTruthy();
    });

    it("gives a viewer no way to send", async () => {
        manager.canManage = false;
        mockServer(() => ({Items: [], Total: 0}));
        wrap(<BroadcastHistory />);
        await screen.findByText(/^Розсилок ще не було|^Розсилок/);
        expect(screen.queryByRole("link", {name: "Надіслати повідомлення"})).toBeNull();
    });
});

describe("Broadcast: details", () => {
    it("shows the facts and the recipients with the failures", async () => {
        const calls = mockServer(call => call.path.includes("/deliveries") ? {Total: 2, Items: [
            {DispatchID: uuid(20), RecipientUserID: uuid(30), RecipientEmail: "bad@example.com", DispatchStatus: "error", Channel: "email", TargetStatus: "error", Error: "550 rejected"},
            {DispatchID: uuid(21), RecipientUserID: uuid(31), RecipientEmail: "ok@example.com", DispatchStatus: "done", Channel: "in_app", TargetStatus: "done", Error: ""},
        ]} : call.path.includes("/preview") ? {Subject: "s", Preheader: "", HTML: "<p>x</p>"} : broadcast(1));
        wrap(<BroadcastDetails broadcastID={uuid(1)} />);
        expect(await screen.findByRole("heading", {name: "Тема 1"})).toBeTruthy();
        const table = await screen.findByRole("table");
        await waitFor(() => expect(within(table).getAllByText("550 rejected").length).toBeGreaterThan(0));
        const rows = within(table).getAllByRole("row").slice(1);
        expect(rows[0].textContent).toContain("bad@example.com");
        expect(rows[1].textContent).toContain("ok@example.com");
        expect(calls.some(call => call.path.endsWith("/deliveries?page=1&pageSize=50"))).toBe(true);
    });

    it("shows the skipped recipients apart from the sent ones, and keeps reading while letters are going", async () => {
        mockServer(call => call.path.includes("/deliveries") ? {Total: 1, Items: [
            {DispatchID: uuid(20), RecipientUserID: uuid(30), RecipientEmail: "a@example.test", DispatchStatus: "done", Channel: "email", TargetStatus: "done", Error: "Пропущено: зарезервований домен"},
        ]} : call.path.includes("/preview") ? {Subject: "s", Preheader: "", HTML: "<p>x</p>"} : broadcast(1, {SentCount: 37, FailedCount: 0, SkippedCount: 3}));
        wrap(<BroadcastDetails broadcastID={uuid(1)} />);
        expect(await screen.findByText("Пропущено: 3")).toBeTruthy();
        const table = await screen.findByRole("table");
        await waitFor(() => expect(within(table).getByText("Пропущено")).toBeTruthy());

        const at = Date.parse("2026-09-29T07:30:00Z");
        const counts = {Status: "done", RecipientCount: 4, SentCount: 0, FailedCount: 0, SkippedCount: 0, CreatedAt: "2026-09-29T07:30:00Z"};
        expect(broadcastRefreshMs(counts, at + 60_000)).toBe(3000);
        expect(broadcastRefreshMs({...counts, SentCount: 1, SkippedCount: 3}, at + 60_000)).toBe(false);
        expect(broadcastRefreshMs(counts, at + 11 * 60_000)).toBe(false);
        expect(broadcastRefreshMs({...counts, Status: "sending"}, at + 11 * 60_000)).toBe(3000);
    });

    it("shows a load error with a retry", async () => {
        mockServer(() => new Response("{}", {status: 500}));
        wrap(<BroadcastDetails broadcastID={uuid(1)} />);
        expect(await screen.findByText("Не вдалося завантажити розсилки")).toBeTruthy();
    });
});

const emailTemplates: unknown[] = [];
const savedTemplates: unknown[] = [];
function savedTemplate(n: number, patch: Record<string, unknown> = {}) {
    return {
        ID: uuid(n), ScopeEventID: EVENT_ID, Name: `Нагадування ${n}`, Channels: ["in_app"], Subject: "", Preheader: "", EmailBody: [], EmailStyling: {},
        InAppTitle: "Старт за годину, {{.user_first_name}}", InAppBody: "<p>Готуйтеся</p>", InAppLink: "/schedule",
        UpdatedBy: uuid(500), UpdatedByName: "Олена Коваленко", CreatedAt: "2026-09-01T00:00:00Z", UpdatedAt: "2026-09-02T00:00:00Z", ...patch,
    };
}
const inAppTemplates: unknown[] = [];
const templateBase = {ScopeEventID: null, NotificationType: "participant.event.finished", Status: "published", PublishedAt: "2026-09-01T00:00:00Z", UpdatedByUserID: null, CreatedAt: "2026-09-01T00:00:00Z", UpdatedAt: "2026-09-01T00:00:00Z", Source: "platform"};

describe("New broadcast", () => {
    beforeEach(() => {
        emailTemplates.splice(0, emailTemplates.length, {...templateBase, ID: uuid(61), Subject: "Привіт, {{.user_name}} {{.team_name}}", Preheader: "", Body: [{type: "button", label: "Відкрити {{.team_name}}", url: "https://x.test"}], Styling: {}});
        savedTemplates.splice(0, savedTemplates.length);
        inAppTemplates.splice(0, inAppTemplates.length, {...templateBase, ID: uuid(62), Title: "Дякуємо, {{.user_name}}", Body: "", Link: "", Icon: "bell", Tone: "neutral", AccentColor: "", Surface: "", AutoDismissMs: null, Actions: [], Dismissible: true});
    });
    async function pickTemplate() {
        fireEvent.pointerDown(await screen.findByRole("button", {name: "Почати з шаблону"}), {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Захід завершено"}));
    }

    function server(extra?: (call: Call) => unknown | undefined) {
        return mockServer(call => {
            const own = extra?.(call);
            if (own !== undefined) return own;
            if (call.path.endsWith("/audience-count")) return {Count: 12};
            if (call.method === "POST" && call.path.endsWith("/manage/broadcasts")) return broadcast(9);
            if (call.path.endsWith("/presets")) return [];
            if (call.method === "GET" && call.path.endsWith("/manage/notification-templates/custom")) return savedTemplates;
            if (call.path.endsWith("/notification-templates/email")) return emailTemplates;
            if (call.path.endsWith("/notification-templates/in-app")) return inAppTemplates;
            if (call.path.includes("/preview")) return {Subject: "s", Preheader: "", HTML: "<p>x</p>"};
            return {};
        });
    }
    // The wizard: the main button goes on, the steps on top go back.
    const next = () => fireEvent.click(screen.getByRole("button", {name: "Далі"}));
    async function toEmail() {
        await screen.findByRole("button", {name: "Почати з шаблону"});
        next();
        return screen.findByRole("textbox", {name: "Тема"});
    }
    const openStep = (name: string) => fireEvent.click(screen.getByRole("button", {name}));
    // On to the last step: a rich-text field reaches the draft a moment after the input, so going on may take a retry.
    const toAudience = () => waitFor(() => {
        const further = screen.queryByRole("button", {name: "Далі"});
        if (further) fireEvent.click(further);
        expect(screen.getByRole("button", {name: "Надіслати повідомлення"})).toBeTruthy();
    });
    async function fillInApp() {
        fireEvent.click(await screen.findByRole("checkbox", {name: "Електронна пошта"}));
        fireEvent.click(screen.getByRole("checkbox", {name: "У застосунку"}));
        next();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        title.textContent = "Старт о 10:00";
        fireEvent.input(title);
    }

    it("names the empty field in place of the email preview", async () => {
        server();
        wrap(<BroadcastCompose />);
        await toEmail();
        expect(screen.getByText("Вкажіть тему листа.")).toBeTruthy();
        expect(screen.queryByText("Виправте помилки в шаблоні, щоб побачити попередній вигляд.")).toBeNull();
    });

    it("counts the audience live, confirms with the count and sends the payload", async () => {
        const calls = server();
        wrap(<BroadcastCompose />);
        await fillInApp();
        await toAudience();
        expect(await screen.findByText("Отримувачів: 12", {}, {timeout: 3000})).toBeTruthy();
        expect(calls.find(call => call.path.endsWith("/audience-count"))?.body).toEqual({Audience: {Kind: "all_participants", Roles: [], UserIDs: [], TeamIDs: []}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати повідомлення"}));
        const dialog = screen.getByText("Надіслати 12 отримувачам?").closest("dialog")!;
        fireEvent.click(within(dialog).getByRole("button", {name: "Надіслати"}));
        await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/manage/notifications/broadcasts/${uuid(9)}`));
        const posted = calls.find(call => call.method === "POST" && call.path.endsWith("/manage/broadcasts"))!.body as Record<string, unknown>;
        expect(posted).toMatchObject({Channels: ["in_app"], Subject: "", InAppTitle: "Старт о 10:00", Audience: {Kind: "all_participants"}});
    });

    it("keeps the confirm dialog open and shows the server error inline", async () => {
        server(call => call.method === "POST" && call.path.endsWith("/manage/broadcasts") ? new Response(JSON.stringify({Status: {Code: 20222, Message: "empty"}}), {status: 400}) : undefined);
        wrap(<BroadcastCompose />);
        await fillInApp();
        await toAudience();
        await screen.findByText("Отримувачів: 12", {}, {timeout: 3000});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати повідомлення"}));
        const dialog = screen.getByText("Надіслати 12 отримувачам?").closest("dialog")!;
        fireEvent.click(within(dialog).getByRole("button", {name: "Надіслати"}));
        expect((await within(dialog).findByRole("alert")).textContent).toBe("У цій аудиторії немає отримувачів.");
        expect(router.push).not.toHaveBeenCalled();
    });

    it("shows no errors before any input; going on shows them, keeps the step and moves focus to the first one", async () => {
        server();
        wrap(<BroadcastCompose />);
        const subject = await toEmail();
        expect(subject.getAttribute("aria-invalid")).toBeNull();
        // The preview names what is missing; no field is marked yet.
        expect(screen.queryByRole("alert")).toBeNull();
        next();
        expect(subject.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getAllByRole("alert").map(alert => alert.textContent)).toContain("Вкажіть тему листа.");
        await waitFor(() => expect(document.activeElement).toBe(subject));
        expect(screen.queryByRole("button", {name: "Надіслати повідомлення"})).toBeNull();
    });

    it("shows a field error once the field is left empty", async () => {
        server();
        wrap(<BroadcastCompose />);
        const subject = await toEmail();
        fireEvent.focusIn(subject);
        fireEvent.focusOut(subject);
        expect(subject.getAttribute("aria-invalid")).toBe("true");
        expect(screen.queryByText("Додайте до листа текст або кнопку.")).toBeNull();
    });

    it("keeps email and in-app errors beside their fields with accessible descriptions", async () => {
        server();
        wrap(<BroadcastCompose />);
        fireEvent.click(await screen.findByRole("checkbox", {name: "У застосунку"}));
        const subject = await toEmail();
        next();
        expect(subject.getAttribute("aria-invalid")).toBe("true");
        const error = document.getElementById(subject.getAttribute("aria-describedby")!);
        expect(error?.textContent).toBe("Вкажіть тему листа.");
        expect(subject.parentElement?.parentElement?.contains(error)).toBe(true);
        subject.textContent = "Тема";
        fireEvent.input(subject);
        openStep("Канал і шаблон");
        fireEvent.click(screen.getByRole("checkbox", {name: "Електронна пошта"}));
        next();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        next();
        const titleError = document.getElementById(title.getAttribute("aria-describedby")!);
        expect(titleError?.textContent).toBe("Вкажіть заголовок повідомлення в застосунку.");
        expect(title.parentElement?.parentElement?.contains(titleError)).toBe(true);
    });

    it("offers no image block in the email editor", async () => {
        server();
        wrap(<BroadcastCompose />);
        await toEmail();
        expect(screen.queryByRole("button", {name: "Додати блок зображення"})).toBeNull();
        expect(screen.getByRole("button", {name: "Додати блок тексту"})).toBeTruthy();
    });

    it("picks teams and counts exactly those", async () => {
        const calls = server(call => call.path.includes("/manage/teams") ? {Items: [{ID: uuid(41), Name: "Alpha", CaptainID: uuid(50), Hidden: false, MemberCount: 3, CreatedAt: "2026-09-01T00:00:00Z"}], Total: 1} : undefined);
        wrap(<BroadcastCompose />);
        await fillInApp();
        await toAudience();
        // The step's own list, after the step's name on top.
        fireEvent.pointerDown(screen.getAllByRole("button", {name: "Кому надіслати"}).at(-1)!, {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "Обрані команди"}));
        fireEvent.click(await screen.findByRole("checkbox", {name: /Alpha/}));
        await waitFor(() => expect(calls.some(call => call.path.endsWith("/audience-count") && JSON.stringify(call.body).includes(uuid(41)))).toBe(true), {timeout: 3000});
        const last = calls.filter(call => call.path.endsWith("/audience-count")).at(-1)!;
        expect(last.body).toEqual({Audience: {Kind: "teams", Roles: [], UserIDs: [], TeamIDs: [uuid(41)]}});
    });

    it("blocks sending without a subject or a body and asks for the picked teams", () => {
        const draft = emptyDraft();
        expect(composeValidation(draft)).toBe("Вкажіть тему листа.");
        expect(composeValidation({...draft, Subject: "Тема"})).toBe("Додайте до листа текст або кнопку.");
        expect(composeValidation({...draft, email: false, inApp: true, InAppTitle: "Так", Audience: {Kind: "teams", Roles: [], UserIDs: [], TeamIDs: []}})).toBe("Оберіть хоча б одну команду.");
        expect(composeValidation({...draft, email: false, inApp: true, InAppTitle: "Так"})).toBe("");
        expect(composeValidation({...draft, email: false})).toBe("Оберіть хоча б один канал.");
    });

    it("asks before closing a filled draft, and closes an untouched one at once", async () => {
        server();
        const untouched = wrap(<BroadcastCompose />);
        await screen.findByRole("button", {name: "Почати з шаблону"});
        fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
        expect(router.push).toHaveBeenCalledWith("/manage/notifications/broadcasts");
        router.push.mockClear();
        untouched.unmount();

        wrap(<BroadcastCompose />);
        await pickTemplate();
        fireEvent.click(screen.getByRole("button", {name: "Закрити"}));
        const ask = await screen.findByRole("alertdialog", {name: "Закрити без збереження?"});
        expect(router.push).not.toHaveBeenCalled();
        fireEvent.click(within(ask).getByRole("button", {name: "Відкинути"}));
        expect(router.push).toHaveBeenCalledWith("/manage/notifications/broadcasts");
    });

    it("does not let a viewer compose", () => {
        manager.canManage = false;
        server();
        wrap(<BroadcastCompose />);
        expect(screen.getByText(/лише для перегляду/)).toBeTruthy();
        expect(screen.queryByRole("button", {name: /Надіслати повідомлення/})).toBeNull();
    });

    it("starts from a template: prefills the email and in-app fields and warns about an unsupported variable", async () => {
        const calls = server();
        wrap(<BroadcastCompose />);
        await pickTemplate();
        // Both channels are on once the template fills them.
        fireEvent.click(screen.getByRole("checkbox", {name: "У застосунку"}));
        fireEvent.click(screen.getByRole("checkbox", {name: "У застосунку"}));
        expect(screen.queryByText("Замінити вміст розсилки шаблоном?")).toBeNull();
        next();
        expect((await screen.findByRole("textbox", {name: "Тема"})).textContent).toContain("Привіт");
        expect(await screen.findByText("Ці змінні недоступні в розсилці й будуть порожніми: team_name.")).toBeTruthy();
        expect(screen.queryByText(/Змінна user_name недоступна/)).toBeNull();
        // The preview is asked for with the unsupported variable already empty.
        await waitFor(() => {
            const preview = calls.filter(call => call.path.includes("/preview")).at(-1)?.body as {Subject: string; Body: unknown[]} | undefined;
            expect(preview?.Subject).toBe("Привіт, {{.user_name}} ");
            expect(JSON.stringify(preview?.Body)).not.toContain("team_name");
        }, {timeout: 3000});
        // The template itself is never written.
        expect(calls.some(call => call.method !== "GET" && call.path.includes("notification-templates") && !call.path.endsWith("/preview"))).toBe(false);
    });

    it("groups all unavailable variables into one warning without changing the draft", async () => {
        server(call => call.path.endsWith("/notification-templates/email") ? emailTemplates.map(item => ({...(item as Record<string, unknown>), Subject: "{{.team_name}} {{.invite_url}} {{.team_url}}"})) : undefined);
        wrap(<BroadcastCompose />);
        await pickTemplate();
        next();
        const note = await screen.findByText("Ці змінні недоступні в розсилці й будуть порожніми: team_name, invite_url, team_url.");
        expect(note.closest("[role=note]")?.querySelectorAll("li")).toHaveLength(0);
        const subject = screen.getByRole("textbox", {name: "Тема"});
        expect([...subject.querySelectorAll("[data-var]")].map(pill => pill.getAttribute("data-var"))).toEqual(["team_name", "invite_url", "team_url"]);
    });

    it("asks before replacing content that is already there", async () => {
        server();
        wrap(<BroadcastCompose />);
        const subject = await toEmail();
        subject.textContent = "Моя тема";
        fireEvent.input(subject);
        // A template is chosen on the first step.
        const back = async () => { openStep("Канал і шаблон"); };
        const forward = async () => { next(); return screen.findByRole("textbox", {name: "Тема"}); };
        await back();
        await pickTemplate();
        const dialog = (await screen.findByText("Замінити вміст розсилки шаблоном?")).closest("dialog")!;
        fireEvent.click(within(dialog).getByRole("button", {name: "Скасувати"}));
        expect((await forward()).textContent).toBe("Моя тема");
        await back();
        await pickTemplate();
        fireEvent.click(within((await screen.findByText("Замінити вміст розсилки шаблоном?")).closest("dialog")!).getByRole("button", {name: "Замінити"}));
        expect((await forward()).textContent).toContain("Привіт");
    });

    it("lists the saved broadcast templates first and applies one with exactly its channels", async () => {
        savedTemplates.push(savedTemplate(70));
        server();
        wrap(<BroadcastCompose />);
        fireEvent.pointerDown(await screen.findByRole("button", {name: "Почати з шаблону"}), {button: 0, ctrlKey: false});
        const menu = await screen.findByRole("menu");
        const headings = [...menu.querySelectorAll(".ib-select-group")].map(item => item.textContent);
        expect(headings).toEqual(["Власні шаблони", "Шаблони за подіями"]);
        fireEvent.click(within(menu).getByRole("menuitemradio", {name: "Нагадування 70"}));
        await waitFor(() => expect((screen.getByRole("checkbox", {name: "Електронна пошта"}) as HTMLInputElement).checked).toBe(false));
        expect((screen.getByRole("checkbox", {name: "У застосунку"}) as HTMLInputElement).checked).toBe(true);
        next();
        expect((await screen.findByRole("textbox", {name: "Заголовок"})).textContent).toContain("Старт за годину");
        expect(screen.queryByRole("textbox", {name: "Тема"})).toBeNull();
    });

    it("saves the message as a template without the audience; a taken name stays beside the name field", async () => {
        let attempt = 0;
        const calls = server(call => {
            if (call.method !== "POST" || !call.path.endsWith("/manage/notification-templates/custom")) return undefined;
            attempt += 1;
            return attempt === 1 ? new Response(JSON.stringify({Status: {Code: 70228, Message: "taken"}}), {status: 409}) : savedTemplate(71, {Name: "Старт"});
        });
        wrap(<BroadcastCompose />);
        await fillInApp();
        // The rich-text title reaches the draft a moment after the input.
        await waitFor(() => {
            fireEvent.click(screen.getByRole("button", {name: /Зберегти як шаблон/}));
            expect(screen.getByText("Зберегти повідомлення як шаблон")).toBeTruthy();
        });
        const dialog = screen.getByText("Зберегти повідомлення як шаблон").closest("dialog")!;
        const name = within(dialog).getByRole("textbox", {name: /Назва шаблону/});
        fireEvent.change(name, {target: {value: "Старт"}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(name.getAttribute("aria-invalid")).toBe("true"));
        expect(document.getElementById(name.getAttribute("aria-describedby")!)?.textContent).toBe("Шаблон з такою назвою вже є. Оберіть іншу назву.");
        fireEvent.change(name, {target: {value: "Старт "}});
        expect(name.getAttribute("aria-invalid")).toBeNull();
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        await waitFor(() => expect(attempt).toBe(2));
        const posted = calls.filter(call => call.method === "POST" && call.path.endsWith("/manage/notification-templates/custom")).at(-1)!.body as Record<string, unknown>;
        expect(posted).toEqual({Name: "Старт", Channels: ["in_app"], Subject: "", Preheader: "", EmailBody: [], EmailStyling: {}, InAppTitle: "Старт о 10:00", InAppBody: "", InAppLink: ""});
        expect(calls.some(call => call.method === "POST" && call.path.endsWith("/manage/broadcasts"))).toBe(false);
    });

    it("offers saving as a template only once the message is complete", async () => {
        server();
        wrap(<BroadcastCompose />);
        const subject = await toEmail();
        expect(screen.queryByRole("button", {name: /Зберегти як шаблон/})).toBeNull();
        next();
        expect(subject.getAttribute("aria-invalid")).toBe("true");
    });
});
