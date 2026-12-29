// @vitest-environment jsdom
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";

const EVENT_ID = "01a0d498-32b3-7a38-8355-30cc209f56ab";
const manager = vi.hoisted(() => ({canManage: true}));
vi.mock("../ManagerShell", () => ({useManager: () => ({event: {EventID: EVENT_ID, Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: manager.canManage})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({push: vi.fn()})}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import {BannersAdmin} from "./BannersAdmin";
import {bannerValidation, emptyBannerForm} from "./bannerModel";
import {clearPageCache} from "@/host/lib/pageCache";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});

const uuid = (n: number) => `0190c6a4-0000-7000-8000-${String(n).padStart(12, "0")}`;
const banner = (n: number, patch: Record<string, unknown> = {}) => ({
    ID: uuid(n), ScopeEventID: EVENT_ID, Text: `Банер ${n}`, LinkURL: "", LinkLabel: "", Level: "info", ActiveFrom: null, ActiveTo: null, Dismissible: true,
    Audience: "everyone", IsActive: true, CreatedAt: "2026-09-29T07:30:00Z", UpdatedAt: "2026-09-29T07:30:00Z", ...patch,
});

type Call = {method: string; path: string; body: unknown};
function mockServer(list: unknown[] | Response) {
    const calls: Call[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (String(input).includes("/table-prefs/")) return new Response(JSON.stringify({Status: {Code: 0}, Data: null}), {status: 200});
        calls.push({method, path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined});
        if (method === "GET" && list instanceof Response) return list;
        if (method === "DELETE") return new Response(JSON.stringify({Status: {Code: 0}, Data: null}), {status: 200});
        return new Response(JSON.stringify({Status: {Code: 0}, Data: method === "GET" ? list : banner(9)}), {status: 200});
    }) as typeof fetch;
    return calls;
}
const wrap = () => render(<BannersAdmin />);

beforeEach(() => {manager.canManage = true; clearPageCache(); localStorage.clear(); window.history.replaceState(null, "", "/manage/notifications/banners");});
afterEach(() => {cleanup(); vi.restoreAllMocks();});

const row = (name: string) => screen.getByText(name).closest("tr")!;
const openNew = async () => {
    fireEvent.click((await screen.findAllByRole("button", {name: "Створити банер"}))[0]);
    return screen.getByRole("dialog");
};
const textbox = (dialog: HTMLElement) => within(dialog).getByRole("textbox", {name: /^Текст/});

describe("Event banners", () => {
    it("lists the banners in the platform's table with their words", async () => {
        mockServer([banner(1), banner(2, {Level: "critical", IsActive: false, Audience: "participants", ActiveFrom: "2026-10-01T08:00:00Z"})]);
        const {container} = wrap();
        await screen.findByText("Банер 1");
        expect(container.querySelector("table.ib-table")).not.toBeNull();
        expect(within(row("Банер 1")).getByText("Без обмежень")).toBeTruthy();
        expect(within(row("Банер 2")).getByText("Критично")).toBeTruthy();
        expect(within(row("Банер 2")).getByText("Вимкнений")).toBeTruthy();
        expect(within(row("Банер 2")).getByText("Учасникам заходу")).toBeTruthy();
    });

    it("tells an ended and a scheduled banner apart from a showing one", async () => {
        mockServer([banner(1, {ActiveTo: "2020-01-01T00:00:00Z"}), banner(2, {ActiveFrom: "2099-01-01T00:00:00Z"}), banner(3)]);
        wrap();
        await screen.findByText("Банер 1");
        expect(within(row("Банер 1")).getByText("Завершився")).toBeTruthy();
        expect(within(row("Банер 2")).getByText("Заплановано")).toBeTruthy();
        expect(within(row("Банер 3")).getByText("Увімкнений")).toBeTruthy();
    });

    it("shows the empty and the error states in the table", async () => {
        mockServer([]);
        const empty = wrap();
        expect(await screen.findByText(/^Банерів ще немає\. Створіть/)).toBeTruthy();
        empty.unmount();
        clearPageCache();
        mockServer(new Response("{}", {status: 500}));
        wrap();
        expect(await screen.findByText("Не вдалося завантажити банери")).toBeTruthy();
    });

    it("creates a banner with a live preview and the API payload", async () => {
        const calls = mockServer([]);
        wrap();
        await screen.findByText(/^Банерів ще немає/);
        const dialog = await openNew();
        const save = within(dialog).getByRole("button", {name: "Зберегти"}) as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        fireEvent.change(textbox(dialog), {target: {value: "Технічні роботи"}});
        expect(dialog.querySelector("[data-testid=banner-preview] .ib-banner")?.textContent).toContain("Технічні роботи");
        fireEvent.change(within(dialog).getByRole("textbox", {name: "Посилання"}), {target: {value: "/faq"}});
        expect(dialog.querySelector("[data-testid=banner-preview] a")?.getAttribute("href")).toBe("/faq");
        fireEvent.click(save);
        await waitFor(() => expect(calls.some(call => call.method === "POST")).toBe(true));
        expect(calls.find(call => call.method === "POST")!.body).toEqual({
            Text: "Технічні роботи", LinkURL: "/faq", LinkLabel: "", Level: "info", ActiveFrom: null, ActiveTo: null, Dismissible: true, Audience: "everyone", IsActive: true,
        });
    });

    it("keeps Save disabled while a saved banner is unchanged", async () => {
        mockServer([banner(1)]);
        wrap();
        await screen.findByText("Банер 1");
        fireEvent.click(screen.getByRole("button", {name: "Редагувати"}));
        const dialog = screen.getByRole("dialog");
        const save = within(dialog).getByRole("button", {name: "Зберегти"});
        expect(save).toHaveProperty("disabled", true);
        fireEvent.change(textbox(dialog), {target: {value: "Інший банер"}});
        expect(save).toHaveProperty("disabled", false);
        fireEvent.change(textbox(dialog), {target: {value: " Банер 1 "}});
        expect(save).toHaveProperty("disabled", true);
    });

    it("turns a banner off at once, before the server answers", async () => {
        const calls: Call[] = [];
        globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
            const method = init?.method ?? "GET";
            if (String(input).includes("/table-prefs/")) return Promise.resolve(new Response(JSON.stringify({Data: null})));
            calls.push({method, path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined});
            if (method === "PUT") return new Promise<Response>(() => undefined);
            return Promise.resolve(new Response(JSON.stringify({Status: {Code: 0}, Data: [banner(1)]})));
        }) as typeof fetch;
        wrap();
        await screen.findByText("Банер 1");
        fireEvent.click(screen.getByRole("button", {name: "Вимкнути"}));
        await waitFor(() => expect(screen.getByRole("button", {name: "Увімкнути"})).toHaveProperty("disabled", false));
        await waitFor(() => expect(calls.find(call => call.method === "PUT")?.body).toMatchObject({Text: "Банер 1", IsActive: false}));
    });

    it("rolls the state back when the save fails", async () => {
        const calls = mockServer([banner(1)]);
        const answer = globalThis.fetch;
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => init?.method === "PUT" ? new Response("{}", {status: 500}) : answer(input, init)) as typeof fetch;
        wrap();
        await screen.findByText("Банер 1");
        fireEvent.click(screen.getByRole("button", {name: "Вимкнути"}));
        await waitFor(() => expect(screen.getByRole("button", {name: "Вимкнути"})).toBeTruthy());
        expect(calls.length).toBeGreaterThan(0);
    });

    it("deletes through the danger confirmation", async () => {
        const calls = mockServer([banner(1)]);
        wrap();
        await screen.findByText("Банер 1");
        fireEvent.click(screen.getByRole("button", {name: "Видалити"}));
        const dialog = screen.getByText("Видалити банер?").closest("dialog")!;
        const confirm = within(dialog).getByRole("button", {name: "Видалити"});
        expect(confirm.className).toContain("ib-btn--danger-solid");
        fireEvent.click(confirm);
        await waitFor(() => expect(calls.some(call => call.method === "DELETE" && call.path.endsWith(`/manage/banners/${uuid(1)}`))).toBe(true));
    });

    it("gives a viewer no actions", async () => {
        manager.canManage = false;
        mockServer([banner(1)]);
        wrap();
        await screen.findByText("Банер 1");
        expect(screen.queryByRole("button", {name: "Створити банер"})).toBeNull();
        for (const name of ["Редагувати", "Вимкнути", "Видалити"]) expect(screen.queryByRole("button", {name})).toBeNull();
    });

    it("validates the text, the link and the window", () => {
        const form = emptyBannerForm();
        expect(bannerValidation(form)).toBe("Вкажіть текст банера.");
        expect(bannerValidation({...form, Text: "x".repeat(281)})).toContain("280");
        expect(bannerValidation({...form, Text: "ok", LinkURL: "javascript:1"})).toContain("http(s)");
        expect(bannerValidation({...form, Text: "ok", ActiveFrom: "2026-10-02T10:00", ActiveTo: "2026-10-01T10:00"})).toContain("пізніше");
        expect(bannerValidation({...form, Text: "ok", LinkURL: "https://a.b"})).toBe("");
    });

    it("keeps every validation error beside its own control", async () => {
        mockServer([banner(1, {Text: "", LinkURL: "javascript:alert(1)", ActiveFrom: "2026-10-02T10:00:00Z", ActiveTo: "2026-10-01T10:00:00Z"})]);
        wrap();
        fireEvent.click(await screen.findByRole("button", {name: "Редагувати"}));
        const dialog = screen.getByRole("dialog");
        fireEvent.blur(textbox(dialog));
        for (const control of [textbox(dialog), within(dialog).getByRole("textbox", {name: "Посилання"}), within(dialog).getByRole("button", {name: "Показувати до"})]) {
            expect(control.getAttribute("aria-invalid")).toBe("true");
            const described = control.getAttribute("aria-describedby")!.split(" ").map(id => document.getElementById(id)).find(node => node?.getAttribute("role") === "alert");
            expect(control.parentElement?.contains(described!)).toBe(true);
        }
    });

    it.each([
        [400, 20224, "Banner text is required", true],
        [500, 0, "Banner text is required", false],
    ])("keeps a known field inline and another failure for the form (%s %s %s)", async (status, code, message, fieldSpecific) => {
        mockServer([]);
        const answer = globalThis.fetch;
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST"
            ? new Response(JSON.stringify({Status: {Code: code, Message: message}}), {status})
            : answer(input, init)) as typeof fetch;
        wrap();
        await screen.findByText(/^Банерів ще немає/);
        const dialog = await openNew();
        fireEvent.change(textbox(dialog), {target: {value: "Valid banner text"}});
        fireEvent.click(within(dialog).getByRole("button", {name: "Зберегти"}));
        const issue = await within(dialog).findByRole("alert");
        expect(issue.id === "banner-text-error").toBe(fieldSpecific);
        expect(textbox(dialog).getAttribute("aria-invalid") === "true").toBe(fieldSpecific);
    });
});