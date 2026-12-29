// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {EVENT_ID, FINISHED, REMINDER, emailTemplate, fakeServer, subscription, uuid} from "./fixtures/server";

const manager = vi.hoisted(() => ({canManage: true}));
const router = vi.hoisted(() => ({replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router}));
vi.mock("../ManagerShell", () => ({useManager: () => ({event: {EventID: EVENT_ID, Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: manager.canManage})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("react-hot-toast", () => {const toast = {success: vi.fn(), error: vi.fn()}; return {default: toast, toast};});

import {toast} from "react-hot-toast";
import {EmailTemplatePage} from "./EmailTemplatePage";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});

const subs = [subscription(FINISHED, "email"), subscription(REMINDER, "email")];
function renderPage(signal = FINISHED, versionID?: string) {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><EmailTemplatePage signal={signal} versionID={versionID} /></QueryClientProvider>);
}

const openMenu = async () => fireEvent.keyDown(await screen.findByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});
const choose = async (name: string) => {await openMenu(); fireEvent.click(await screen.findByRole("menuitem", {name}));};

describe("Email page", () => {
    afterEach(() => { cleanup(); manager.canManage = true; router.replace.mockClear(); vi.restoreAllMocks(); });

    it("shows the platform template read-only with its live preview", async () => {
        fakeServer("email", subs, [emailTemplate(1, FINISHED)]);
        renderPage();
        const frame = await screen.findByTitle("Перегляд листа");
        await waitFor(() => expect(frame.getAttribute("srcdoc")).toContain("Привіт, учаснику"));
        expect(screen.getByRole("heading", {level: 1, name: "Захід завершено"})).toBeTruthy();
        expect(screen.getByRole("textbox", {name: "Тема листа", hidden: true}).closest("[inert]")).not.toBeNull();
        // Only the top orange notice: no second “View only” box in the body.
        expect(screen.queryByTestId("body-readonly")).toBeNull();
        expect(screen.getByTestId("template-notice").textContent).toContain("шаблон за замовчуванням");
        expect(screen.queryByText(/Натисніть «Редагувати»/)).toBeNull();
        expect(screen.getByRole("button", {name: "Налаштувати для заходу"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Зберегти чернетку"})).toBeNull();
        expect(screen.queryByRole("button", {name: /Відновити шаблон за замовчуванням/})).toBeNull();
    });

    it("shows the read-only notice on a published event copy and none on a draft", async () => {
        fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "published"})]);
        renderPage();
        const notice = await screen.findByTestId("template-notice");
        expect(notice.textContent).toContain("Тільки перегляд. Натисніть «Редагувати»");
        expect(notice.textContent).not.toContain("стандартний шаблон");
        expect(screen.getAllByText(/Тільки перегляд/)).toHaveLength(1);
        cleanup();
        fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "draft"})]);
        renderPage();
        await screen.findByRole("textbox", {name: "Тема листа"});
        expect(screen.queryByTestId("template-notice")).toBeNull();
    });

    it("tells a viewer the page is read-only instead of pointing to 'Edit'", async () => {
        manager.canManage = false;
        fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "published"})]);
        renderPage();
        const notice = await screen.findByTestId("template-notice");
        expect(notice.textContent).toContain("Ваш доступ лише для перегляду");
        expect(notice.textContent).not.toContain("Редагувати");
    });

    it("labels the sending switch and hides the empty body field while read-only", async () => {
        fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "published"})]);
        renderPage();
        await screen.findByTestId("template-notice");
        const toggle = screen.getByRole("switch", {name: "Надсилати для цього заходу"});
        expect(toggle.closest("label")?.textContent).toContain("Надсилати");
        expect(screen.queryByRole("group", {name: "Текст", hidden: true})).toBeNull();
    });

    it("copies the template for the event and moves to the copy", async () => {
        const calls = fakeServer("email", subs, [emailTemplate(1, FINISHED)]);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Налаштувати для заходу"}));
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/manage/notifications/templates/email/${FINISHED}?id=${uuid(900)}`));
        expect(calls.some(call => call.method === "POST" && call.path.endsWith(`${uuid(1)}/customize`))).toBe(true);
    });

    it("edits a draft with save and publish, and offers the standard template", async () => {
        const calls = fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "draft"})]);
        renderPage();
        const subject = await screen.findByRole("textbox", {name: "Тема листа"});
        expect(subject.closest("[inert]")).toBeNull();
        expect(screen.getByRole("button", {name: "Опублікувати"})).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Зберегти чернетку"})).toBeNull();
        subject.textContent = "Нова тема";
        fireEvent.input(subject);
        expect(screen.getByRole("button", {name: "Опублікувати"})).toBeTruthy();
        await waitFor(() => expect(calls.some(call => call.method === "PUT" && call.path.endsWith(uuid(2)))).toBe(true), {timeout: 3000});
        expect((calls.find(call => call.method === "PUT" && call.path.endsWith(uuid(2)))!.body as {Subject: string}).Subject).toBe("Нова тема");
    });

    it("does not save an empty subject", async () => {
        fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "draft"})]);
        renderPage();
        const subject = await screen.findByRole("textbox", {name: "Тема листа"});
        subject.textContent = "";
        fireEvent.input(subject);
        expect(screen.getByRole("alert").textContent).toContain("тему листа");
        expect(screen.getByText("Не збережено: є помилки")).toBeTruthy();
    });

    it("acknowledges the saved subject without clearing a later edit", async () => {
        const template = emailTemplate(2, FINISHED, {Source: "event", Status: "draft"});
        fakeServer("email", subs, [emailTemplate(1, FINISHED), template]);
        const fetch = globalThis.fetch;
        let acknowledge!: (response: Response) => void;
        const pending = new Promise<Response>(resolve => { acknowledge = resolve; });
        globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => init?.method === "PUT" ? pending : fetch(input, init)) as typeof fetch;
        renderPage();
        const subject = await screen.findByRole("textbox", {name: "Тема листа"});
        const sent = () => vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === "PUT");
        subject.textContent = "Sent subject"; fireEvent.input(subject);
        await waitFor(() => expect(sent()).toHaveLength(1), {timeout: 3000});
        expect(subject.closest("[inert]")).toBeNull();
        subject.textContent = "Later subject"; fireEvent.input(subject);
        acknowledge(new Response(JSON.stringify({Status: {Code: 0}, Data: {...template, Subject: "Sent subject"}}), {status: 200}));
        await waitFor(() => expect(sent()).toHaveLength(2), {timeout: 3000});
        expect(subject.textContent).toBe("Later subject");
    });

    it("returns to the standard template only after a confirmation", async () => {
        const calls = fakeServer("email", subs, [emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "draft"})]);
        renderPage();
        await choose("Відновити шаблон за замовчуванням");
        expect(calls.some(call => call.method === "DELETE")).toBe(false);
        fireEvent.click(within(screen.getByRole("alertdialog", {name: "Відновити шаблон за замовчуванням?", hidden: true})).getByRole("button", {name: "Відновити шаблон за замовчуванням", hidden: true}));
        await waitFor(() => expect(calls.some(call => call.method === "DELETE" && call.path.endsWith(`email/type/${FINISHED}`))).toBe(true));
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/manage/notifications/templates/email/${FINISHED}`));
    });

    it("lists the versions and restores an older one as a draft", async () => {
        const calls = fakeServer("email", subs, [
            emailTemplate(1, FINISHED), emailTemplate(2, FINISHED, {Source: "event", Status: "published", Subject: "Опублікована тема"}), emailTemplate(3, FINISHED, {Source: "event", Status: "unpublished", Subject: "Стара тема", PublishedAt: "2026-08-01T00:00:00Z"}),
        ]);
        renderPage();
        await choose("Версії шаблону");
        expect(screen.getByText("Стара тема")).toBeTruthy();
        expect(screen.getByText("Поточна версія")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Відкрити"}).getAttribute("href")).toBe(`/manage/notifications/templates/email/${FINISHED}?id=${uuid(3)}`);
        fireEvent.click(screen.getAllByRole("button", {name: "Відновити як чернетку"})[1]);
        fireEvent.click(within(screen.getByRole("alertdialog", {name: "Відновити цю версію?", hidden: true})).getByRole("button", {name: "Відновити як чернетку", hidden: true}));
        await waitFor(() => expect(calls.some(call => call.method === "POST" && call.path.endsWith(`${uuid(3)}/rollback`))).toBe(true));
    });

    it("keeps the reminder timing on the template, default 7 days", async () => {
        const calls = fakeServer("email", subs, [emailTemplate(1, REMINDER)]);
        renderPage(REMINDER);
        const days = await screen.findByRole("spinbutton", {name: /За скільки днів/}) as HTMLInputElement;
        expect(days.value).toBe("7");
        fireEvent.change(days, {target: {value: "10"}});
        fireEvent.blur(days);
        await waitFor(() => expect(calls.some(call => call.method === "PUT")).toBe(true));
        expect(calls.find(call => call.method === "PUT")!.body).toEqual({SignalType: REMINDER, Channel: "email", Enabled: true, Audience: {kind: "all_participants"}, Config: {days_before_start: 10}});
    });

    it("has no reminder field on other emails and nothing to change for a viewer", async () => {
        manager.canManage = false;
        fakeServer("email", subs, [emailTemplate(1, FINISHED)]);
        renderPage();
        await screen.findByTitle("Перегляд листа");
        expect(screen.queryByRole("spinbutton", {name: /За скільки днів/})).toBeNull();
        expect(screen.queryByRole("button", {name: "Налаштувати для заходу"})).toBeNull();
    });

    it("says so for an unknown template", async () => {
        fakeServer("email", subs, [emailTemplate(1, FINISHED)]);
        renderPage("participant.unknown");
        expect(await screen.findByText("Такого шаблону для цього заходу немає.")).toBeTruthy();
    });
});

it("associates a missing subject error with its editor instead of the page footer", async () => {
 fakeServer("email", subs, [emailTemplate(2, FINISHED, {Source: "event", Status: "draft", Subject: ""})]);
 renderPage();
 const field = await screen.findByRole("textbox", {name: "Тема листа"});
 await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
 const error = document.getElementById(field.getAttribute("aria-describedby")!);
 expect(error?.textContent).toContain("Додайте тему листа.");
 expect(field.closest(".event-manage-field")?.contains(error)).toBe(true);
});

it("says that the text was changed elsewhere when the server refuses the version", async () => {
    const template = emailTemplate(2, FINISHED, {Source: "event", Status: "draft"});
    fakeServer("email", subs, [emailTemplate(1, FINISHED), template]);
    const fetch = globalThis.fetch;
    const sent: unknown[] = [];
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "PUT") return fetch(input, init);
        sent.push(init);
        return Promise.resolve(new Response(JSON.stringify({Status: {Code: 40000 + 1103}}), {status: 409}));
    }) as typeof fetch;
    renderPage();
    const subject = await screen.findByRole("textbox", {name: "Тема листа"});
    subject.textContent = "Моя тема"; fireEvent.input(subject);
    await waitFor(() => expect(sent).toHaveLength(1), {timeout: 3000});
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const shown = vi.mocked(toast.error).mock.calls.at(-1)![0] as unknown as {props: {text: string; action: {label: string}}};
    expect(shown.props.text).toContain("Текст змінили в іншій вкладці");
    expect(shown.props.action.label).toBeTruthy();
});
