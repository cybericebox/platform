// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {EVENT_ID, FINISHED, fakeServer, inAppTemplate, subscription, uuid} from "./fixtures/server";

const router = vi.hoisted(() => ({replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router}));
vi.mock("../ManagerShell", () => ({useManager: () => ({event: {EventID: EVENT_ID, Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import {InAppTemplatePage} from "./InAppTemplatePage";

const subs = [subscription(FINISHED, "in_app")];
function renderPage() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><InAppTemplatePage signal={FINISHED} /></QueryClientProvider>);
}

describe("On-site notification page", () => {
    afterEach(() => { cleanup(); router.replace.mockClear(); vi.restoreAllMocks(); });

    it("shows the platform template read-only next to the preview", async () => {
        fakeServer("in_app", subs, [inAppTemplate(1)]);
        const {container} = renderPage();
        await screen.findByText("Спливаюче повідомлення");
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
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/manage/notifications/${FINISHED}?id=${uuid(900)}`));
        expect(calls.some(call => call.method === "POST" && call.path.endsWith(`${uuid(1)}/customize`))).toBe(true);
    });

    it("edits the draft with every field labelled and validates the title", async () => {
        fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "draft"})]);
        renderPage();
        const title = await screen.findByRole("textbox", {name: "Заголовок"});
        for (const name of ["Про поле «Заголовок»", "Про поле «Текст»", "Про поле «Посилання»", /^Про поле «.*вигляд/i, "Про поле «Час показу спливаючого повідомлення, секунди»", "Про поле «Кнопка»"]) expect(screen.getByRole("button", {name})).toBeTruthy();
        expect(screen.getByRole("button", {name: "Відновити шаблон за замовчуванням"})).toBeTruthy();
        title.textContent = "";
        fireEvent.input(title);
        const problem = screen.getByRole("alert");
        expect(problem.textContent).toBe("Заповніть заголовок.");
        expect(title.getAttribute("aria-describedby")).toBe(problem.id);
        expect(title.getAttribute("aria-invalid")).toBe("true");
        expect(title.closest(".event-manage-field")?.contains(problem)).toBe(true);
        expect((screen.getByRole("button", {name: "Зберегти чернетку"}) as HTMLButtonElement).disabled).toBe(true);
    });

    it("saves the optional English text written under its own tab", async () => {
        const calls = fakeServer("in_app", subs, [inAppTemplate(1), inAppTemplate(2, {Source: "event", Status: "draft"})]);
        const {container} = renderPage();
        const ukrainian = await screen.findByRole("textbox", {name: "Заголовок"});
        fireEvent.click(screen.getByRole("tab", {name: "English"}));
        const english = screen.getByRole("textbox", {name: "Заголовок"});
        expect(english).not.toBe(ukrainian);
        english.textContent = "The event is over";
        fireEvent.input(english);
        expect(container.querySelector(".ib-head-popin .ib-head-card__title")?.textContent).toContain("The event is over");
        fireEvent.click(screen.getByRole("button", {name: "Зберегти чернетку"}));
        await waitFor(() => expect(calls.find(call => call.method === "PUT")?.body).toMatchObject({TitleEn: "The event is over", Title: inAppTemplate(2).Title}));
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
        expect(screen.getByRole("button", {name: "Зберегти чернетку"})).toHaveProperty("disabled", true);
        title.textContent = "Sent title"; fireEvent.input(title);
        fireEvent.click(screen.getByRole("button", {name: "Зберегти чернетку"}));
        expect(title.closest("[inert]")).toBeNull();
        title.textContent = "Later title"; fireEvent.input(title);
        acknowledge(new Response(JSON.stringify({Status: {Code: 0}, Data: {...template, Title: "Sent title"}}), {status: 200}));
        await waitFor(() => expect((screen.getByRole("button", {name: "Зберегти чернетку"}) as HTMLButtonElement).disabled).toBe(false));
        expect(title.textContent).toBe("Later title");
        title.textContent = "Sent title"; fireEvent.input(title);
        expect(screen.getByRole("button", {name: "Зберегти чернетку"})).toHaveProperty("disabled", true);
    });
});
