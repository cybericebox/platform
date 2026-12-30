// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {EVENT_ID, FINISHED, fakeServer, inAppTemplate, subscription, uuid} from "./fixtures/server";

const router = vi.hoisted(() => ({replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router}));
vi.mock("../ManagerShell", () => ({useManager: () => ({event: {EventID: EVENT_ID, Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("react-hot-toast", () => {const toast = {success: vi.fn(), error: vi.fn()}; return {default: toast, toast};});

import {toast} from "react-hot-toast";
import {ApiErrorCode} from "@/api/apiErrors";
import {versionOfTime} from "@/api/versioned";
import {InAppTemplatePage} from "./InAppTemplatePage";

const subs = [subscription(FINISHED, "in_app")];
function renderPage() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><InAppTemplatePage signal={FINISHED} /></QueryClientProvider>);
}

const openMenu = async () => fireEvent.keyDown(await screen.findByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});

describe("On-site notification page", () => {
    afterEach(() => { cleanup(); router.replace.mockClear(); vi.restoreAllMocks(); });

    it("shows the platform template read-only next to the preview", async () => {
        fakeServer("in_app", subs, [inAppTemplate(1)]);
        const {container} = renderPage();
        fireEvent.mouseDown(await screen.findByRole("tab", {name: "Спливаюче повідомлення"}), {button: 0, ctrlKey: false});
        expect(container.querySelector(".ib-head-popin strong")?.textContent).toBe("CTF 2027");
        expect(screen.getAllByRole("textbox", {name: "Заголовок", hidden: true})[0].closest("[inert]")).not.toBeNull();
        expect(screen.getByRole("button", {name: "Налаштувати для заходу"})).toBeTruthy();
        expect(screen.getByTestId("template-notice").textContent).toContain("шаблон за замовчуванням");
    });

    it("shows the read-only notice on a published copy and none on a draft", async () => {
        fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "published"})]);
        renderPage();
        expect((await screen.findByTestId("template-notice")).textContent).toContain("Тільки перегляд. Натисніть «Редагувати»");
        cleanup();
        fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "draft"})]);
        renderPage();
        await screen.findByText("Спливаюче повідомлення");
        expect(screen.queryByTestId("template-notice")).toBeNull();
    });

    it("copies the template for the event and moves to the copy", async () => {
        const calls = fakeServer("in_app", subs, [inAppTemplate(1)]);
        renderPage();
        fireEvent.click(await screen.findByRole("button", {name: "Налаштувати для заходу"}));
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/manage/notifications/templates/site/${FINISHED}?id=${uuid(900)}`));
        expect(calls.some(call => call.method === "POST" && call.path.endsWith(`${uuid(1)}/customize`))).toBe(true);
    });

    it("edits the draft with every field labelled and validates the title", async () => {
        fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "draft"})]);
        renderPage();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        for (const name of ["Про поле «Заголовок»", "Про поле «Текст»", "Про поле «Посилання»", "Про поле «Вигляд повідомлення»", "Про поле «Час показу спливної картки (с)»", "Про поле «Додаткова кнопка»"]) expect(screen.getByRole("button", {name})).toBeTruthy();
        await openMenu();
        expect(await screen.findByRole("menuitem", {name: "Відновити шаблон за замовчуванням"})).toBeTruthy();
        fireEvent.keyDown(screen.getByRole("menu"), {key: "Escape"});
        title.textContent = "";
        fireEvent.input(title);
        const problem = screen.getByRole("alert");
        expect(problem.textContent).toBe("Заповніть заголовок.");
        expect(title.getAttribute("aria-describedby")).toBe(problem.id);
        expect(title.getAttribute("aria-invalid")).toBe("true");
        expect(title.parentElement?.parentElement?.contains(problem)).toBe(true);
        expect(screen.getByText("Не збережено: є помилки")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Зберегти чернетку"})).toBeNull();
    });

    it("saves the optional English text written under its own tab", async () => {
        const calls = fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "draft"})]);
        const {container} = renderPage();
        const ukrainian = await screen.findByRole("textbox", {name: "Заголовок"});
        fireEvent.click(screen.getByRole("button", {name: "EN"}));
        const english = screen.getByRole("textbox", {name: "Заголовок"});
        expect(english).not.toBe(ukrainian);
        english.textContent = "The event is over";
        fireEvent.input(english);
        fireEvent.mouseDown(screen.getByRole("tab", {name: "Спливаюче повідомлення"}), {button: 0, ctrlKey: false});
        expect(container.querySelector(".ib-head-popin .ib-head-card__title")?.textContent).toContain("The event is over");
        await waitFor(() => expect(calls.find(call => call.method === "PUT")?.body).toMatchObject({TitleEn: "The event is over", Title: inAppTemplate(2).Title}), {timeout: 3000});
    });

    it("keeps a later title edit and compares against the acknowledged save", async () => {
        const template = inAppTemplate(2, {Source: "event", Status: "draft"});
        fakeServer("in_app", subs, [inAppTemplate(1), template]);
        const fetch = globalThis.fetch;
        let acknowledge!: (response: Response) => void;
        const pending = new Promise<Response>(resolve => { acknowledge = resolve; });
        globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => init?.method === "PUT" ? pending : fetch(input, init)) as typeof fetch;
        renderPage();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        const sent = () => vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === "PUT");
        title.textContent = "Sent title"; fireEvent.input(title);
        await waitFor(() => expect(sent()).toHaveLength(1), {timeout: 3000});
        expect(title.closest("[inert]")).toBeNull();
        title.textContent = "Later title"; fireEvent.input(title);
        acknowledge(new Response(JSON.stringify({Status: {Code: 0}, Data: {...template, Title: "Sent title"}}), {status: 200}));
        // The later words are written after the first answer, against what it acknowledged.
        await waitFor(() => expect(sent()).toHaveLength(2), {timeout: 3000});
        expect(title.textContent).toBe("Later title");
    });
    it("sends the version the text was started from, and stops with a warning when somebody else wrote since", async () => {
        const template = inAppTemplate(2, {Source: "event", Status: "draft"});
        fakeServer("in_app", subs, [inAppTemplate(1), template]);
        const fetch = globalThis.fetch;
        const sent: (string | undefined)[] = [];
        globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method !== "PUT") return fetch(input, init);
            sent.push((init.headers as Record<string, string>)["If-Match"]);
            return Promise.resolve(new Response(JSON.stringify({Status: {Code: 20000 + ApiErrorCode.EventModified}}), {status: 409}));
        }) as typeof fetch;
        renderPage();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        title.textContent = "Mine"; fireEvent.input(title);
        await waitFor(() => expect(sent).toHaveLength(1), {timeout: 3000});
        expect(sent[0]).toBe(versionOfTime(template.UpdatedAt as string));
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Не збережено"));
        // The typed words stay, and nothing is repeated over the other person's text.
        expect(title.textContent).toBe("Mine");
        await new Promise(resolve => setTimeout(resolve, 1200));
        expect(sent).toHaveLength(1);
    });
});
