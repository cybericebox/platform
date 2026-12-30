// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("./ManagerShell", () => ({useManager: () => ({event: {EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => Promise.resolve(null), putTablePrefs: vi.fn(), deleteTablePrefs: vi.fn()}));

import {MailJournal} from "./MailJournal";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});

function item(n: number, patch: Record<string, unknown> = {}) {
    return {
        ID: `0190c6a4-0000-7000-8000-0000000000${String(n).padStart(2, "0")}`, NotificationType: "participant.event.finished", Status: "done",
        CreatedAt: "2026-09-29T07:30:00Z", UpdatedAt: "2026-09-29T07:30:00Z", RecipientEmail: `user${n}@example.com`,
        Targets: [{Channel: "email", Status: "done", Attempts: 1, Transport: "platform", Recipient: `user${n}@example.com`, UpdatedAt: "2026-09-29T07:30:00Z"}], ...patch,
    };
}

function mockApi(pages: Array<{Items: unknown[]; Total: number}>) {
    const urls: string[] = [];
    let index = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        const page = pages[Math.min(index++, pages.length - 1)];
        return new Response(JSON.stringify({Status: {Code: 0}, Data: page}), {status: 200});
    }) as typeof fetch;
    return urls;
}

function renderJournal() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><MailJournal /></QueryClientProvider>);
}

describe("Sending log", () => {
    afterEach(() => {cleanup(); window.localStorage.clear(); window.history.replaceState(null, "", "/");});

    it("is its own page with the index table", async () => {
        mockApi([{Items: [item(1), item(2, {Targets: [{Channel: "email", Status: "error", Error: "550 rejected", Attempts: 3, Transport: "event", Recipient: "user2@example.com", UpdatedAt: "2026-09-29T07:31:00Z"}]})], Total: 2}]);
        renderJournal();
        expect(screen.getByRole("heading", {name: "Журнал сповіщень"})).toBeTruthy();
        const table = screen.getByRole("table");
        expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent).filter(Boolean)).toEqual(["Тип", "Отримувач", "Пошта", "Канал", "Статус", "Створено"]);
        await waitFor(() => expect(within(table).getByText("user1@example.com")).toBeTruthy());
        // Why it failed is said only in the details.
        expect(within(table).queryByText(/550 rejected/)).toBeNull();
        expect(within(table).getAllByText("Електронна пошта").length).toBeGreaterThan(0);
    });

    it("shows a deferred send as deferred with its reason, not as an error", async () => {
        mockApi([{Items: [item(3, {Targets: [{Channel: "email", Status: "deferred", Error: "Відкладено: вичерпано добовий ліміт", Attempts: 0, Transport: "event", Recipient: "user3@example.com", UpdatedAt: "2026-09-29T07:31:00Z"}]})], Total: 1}]);
        renderJournal();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getByText("user3@example.com")).toBeTruthy());
        // One column says how it ended, and it never says «Виконано».
        expect(within(table).getAllByText("Відкладено")).toHaveLength(1);
        expect(within(table).queryByText("Виконано")).toBeNull();
        expect(within(table).queryByText(/вичерпано добовий ліміт/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Захід завершено"}));
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        expect(within(dialog).getByText("Причина: Відкладено: вичерпано добовий ліміт")).toBeTruthy();
    });

    it("says why in its own words when the server sends a reason code, and marks a skipped letter", async () => {
        const target = (patch: Record<string, unknown>) => ({Channel: "email", Attempts: 0, Transport: "event", UpdatedAt: "2026-09-29T07:31:00Z", ...patch});
        mockApi([{Items: [
            item(1, {Targets: [target({Status: "skipped", Recipient: "a@example.com", Error: "Пропущено: …", ReasonCode: "skipped_reserved_domain"})]}),
            item(2, {Targets: [target({Status: "error", Recipient: "b@example.com", Error: "cannot parse", ReasonCode: "a_code_of_tomorrow"})]}),
        ], Total: 2}]);
        renderJournal();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getByText("a@example.com")).toBeTruthy());
        expect(within(table).getAllByText("Пропущено")).toHaveLength(1);
        // Why is under the pointer and in the details, never written into the row.
        expect(within(table).queryByText(/RFC 2606/)).toBeNull();
        expect(within(table).queryByText(/cannot parse/)).toBeNull();
        expect(within(table).queryByText("Виконано")).toBeNull();
        const open = screen.getAllByRole("button", {name: "Захід завершено"});
        fireEvent.click(open[0]);
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        const reason = within(dialog).getByText("Причина: Не надсилався: домен адреси зарезервований (RFC 2606). Перевірте адресу отримувача.");
        expect(reason.parentElement!.className).not.toContain("event-manage-mail__error");
        expect(within(dialog).queryByText(/Пропущено: …/)).toBeNull();
        fireEvent.click(within(dialog).getAllByRole("button", {name: "Закрити"}).at(-1)!);
        fireEvent.click(open[1]);
        expect(within(screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!).getByText("Помилка: cannot parse")).toBeTruthy();
    });

    it("opens the details of a row: recipient, attempts, transport and errors", async () => {
        mockApi([{Items: [item(2, {Targets: [{Channel: "email", Status: "error", Error: "550 rejected", Attempts: 3, Transport: "event", Recipient: "user2@example.com", FallbackError: "timeout", UpdatedAt: "2026-09-29T07:31:00Z"}]})], Total: 1}]);
        renderJournal();
        fireEvent.click(await screen.findByRole("button", {name: "Захід завершено"}));
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        expect(within(dialog).getByText("Помилка: 550 rejected")).toBeTruthy();
        expect(within(dialog).getByText(/Спроби: 3 · Транспорт: SMTP заходу/)).toBeTruthy();
        expect(within(dialog).getAllByText("user2@example.com").length).toBeGreaterThan(0);
        expect(within(dialog).getByText(/timeout/)).toBeTruthy();
    });

    it("marks SMTP test rows with 'Test'", async () => {
        mockApi([{Items: [item(1, {NotificationType: "smtp_test"}), item(2)], Total: 2}]);
        renderJournal();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getByText("Тест")).toBeTruthy());
        expect(within(table).getByText("Перевірка SMTP")).toBeTruthy();
        expect(within(table).getAllByText("Тест")).toHaveLength(1);
    });

    it("shows 'Broadcast' with a link to the broadcast when the row has a BroadcastID", async () => {
        mockApi([{Items: [item(1, {NotificationType: "broadcast", BroadcastID: "0190c6a4-0000-7000-8000-00000000abcd"}), item(2)], Total: 2}]);
        renderJournal();
        fireEvent.click(await screen.findByRole("button", {name: "Розсилка"}));
        const link = screen.getByRole("link", {name: "Відкрити розсилку"});
        expect(link.getAttribute("href")).toBe("/manage/notifications/broadcasts/0190c6a4-0000-7000-8000-00000000abcd");
        expect(screen.getAllByRole("link")).toHaveLength(1);
    });

    it("shows the empty state inside the table body", async () => {
        mockApi([{Items: [], Total: 0}]);
        renderJournal();
        await waitFor(() => expect(within(screen.getByRole("table")).getByText(/^Листів учасникам ще не надсилали\./)).toBeTruthy());
    });

    it("asks the server for the filtered page and walks the pages by number", async () => {
        window.history.replaceState(null, "", "/?f.type=in%3Asmtp_test&f.result=in%3Aerror&f.status=in%3Apending");
        const urls = mockApi([{Items: [item(1)], Total: 80}, {Items: [item(2)], Total: 80}]);
        renderJournal();
        await screen.findByText("user1@example.com");
        expect(urls.at(-1)).toContain("type=smtp_test&status=pending&result=error&page=1&pageSize=50&sortBy=created&sortDir=desc");
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await screen.findByText("user2@example.com");
        expect(urls.at(-1)).toContain("page=2");
    });

    it("shows the in-app recipient user as name and email, in the row and in the details", async () => {
        window.history.replaceState(null, "", "/?f.channel=in%3Ain_app");
        mockApi([{Items: [item(1, {RecipientName: "Ірина Коваль", Targets: [{Channel: "in_app", Status: "done", Attempts: 1, Recipient: "iryna@example.com", RecipientName: "Ірина Коваль", UpdatedAt: "2026-09-29T07:30:00Z"}]}), item(2, {RecipientEmail: "", Targets: [{Channel: "in_app", Status: "done", Attempts: 1, Recipient: "solo@example.com", UpdatedAt: "2026-09-29T07:30:00Z"}]})], Total: 2}]);
        renderJournal();
        const table = screen.getByRole("table");
        expect(await within(table).findByText("Ірина Коваль")).toBeTruthy();
        expect(within(table).getByText("iryna@example.com")).toBeTruthy();
        expect(within(table).getByText("solo@example.com")).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button", {name: "Захід завершено"})[0]);
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        expect(within(dialog).getByText("Ірина Коваль (user1@example.com)")).toBeTruthy();
        expect(within(dialog).getAllByText(/Ірина Коваль/)).toHaveLength(1);
    });

    it("shows the recipient once at the top as a participant link, not in the channel cards", async () => {
        const uid = "0190c6a4-1111-7000-8000-000000000001";
        mockApi([{Items: [item(1, {RecipientName: "Ірина Коваль", RecipientUserID: uid, Targets: [
            {Channel: "email", Status: "done", Attempts: 1, Transport: "platform", Recipient: "user1@example.com", UpdatedAt: "2026-09-29T07:30:00Z"},
            {Channel: "in_app", Status: "done", Attempts: 1, Recipient: "user1@example.com", RecipientName: "Ірина Коваль", UpdatedAt: "2026-09-29T07:30:00Z"}]})], Total: 1}]);
        renderJournal();
        fireEvent.click(await screen.findByRole("button", {name: "Захід завершено"}));
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        const link = within(dialog).getByRole("link", {name: "Ірина Коваль (user1@example.com)"});
        expect(link.getAttribute("href")).toBe(`/manage/participants?person=${uid}`);
        expect(within(dialog).getAllByText("Отримувач:")).toHaveLength(1);
        expect(within(dialog).queryAllByText(/user1@example\.com/)).toHaveLength(1);
    });

    it("shows the recipient as plain text without a real user id", async () => {
        mockApi([{Items: [item(1, {RecipientUserID: "00000000-0000-0000-0000-000000000000"}), item(2, {RecipientUserID: undefined})], Total: 2}]);
        renderJournal();
        for (const n of [0, 1]) {
            fireEvent.click((await screen.findAllByRole("button", {name: "Захід завершено"}))[n]);
            const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
            expect(within(dialog).getAllByText(`user${n + 1}@example.com`).length).toBeGreaterThan(0);
            expect(within(dialog).queryByRole("link", {name: `user${n + 1}@example.com`})).toBeNull();
            fireEvent.click(within(dialog).getAllByRole("button", {name: "Закрити"}).at(-1)!);
        }
    });

    it("shows a 530 authentication failure as the friendly SMTP line with the raw text, in the details only", async () => {
        const raw = "email: failed to send: gomail: could not send email 1: 530 Authentication required";
        mockApi([{Items: [item(1, {Targets: [{Channel: "email", Status: "error", Error: raw, ErrorKind: "smtp_auth", ErrorCode: "530", Attempts: 1, Transport: "event", Recipient: "user1@example.com", UpdatedAt: "2026-09-29T07:31:00Z"}]})], Total: 1}]);
        renderJournal();
        const open = await screen.findByRole("button", {name: "Захід завершено"});
        expect(within(screen.getByRole("table")).queryByText(raw)).toBeNull();
        fireEvent.click(open);
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        expect(within(dialog).getByText("Помилка: SMTP-сервер відхилив вхід: перевірте логін і пароль SMTP")).toBeTruthy();
        expect(within(dialog).getByText("Технічні деталі")).toBeTruthy();
        expect(within(dialog).getByText(raw)).toBeTruthy();
    });

    it("shows the fallback failure beside the SMTP one in the details", async () => {
        mockApi([{Items: [item(1, {Targets: [{Channel: "email", Status: "error", Error: "535 5.7.8 bad credentials", ErrorKind: "smtp_auth", ErrorCode: "535", FallbackError: "554 rejected", FallbackErrorKind: "smtp_other", FallbackErrorCode: "554", Attempts: 1, Transport: "event", Recipient: "user1@example.com", UpdatedAt: "2026-09-29T07:31:00Z"}]})], Total: 1}]);
        renderJournal();
        fireEvent.click(await screen.findByRole("button", {name: "Захід завершено"}));
        const dialog = screen.getByText("Деталі надсилання", {selector: "h2"}).closest("aside")!;
        expect(within(dialog).getByText("Резерв після помилки SMTP заходу: Помилка SMTP (554)")).toBeTruthy();
        expect(within(dialog).getByText("535 5.7.8 bad credentials")).toBeTruthy();
        expect(within(dialog).getAllByText("Технічні деталі")).toHaveLength(2);
    });

    it("holds the reading to the moment it left the first page, so new records do not push it", async () => {
        const urls = mockApi([{Items: [item(1)], Total: 80}, {Items: [item(2)], Total: 80}, {Items: [item(1)], Total: 81}]);
        renderJournal();
        await screen.findByText("user1@example.com");
        expect(new URL(urls[0]!).searchParams.get("to")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await screen.findByText("user2@example.com");
        const held = new URL(urls.at(-1)!).searchParams.get("to")!;
        expect(Date.parse(held)).toBeGreaterThan(Date.parse("2026-09-29T07:30:00Z"));
        expect(new URLSearchParams(window.location.search).get("at")).toBe(held);
        expect(screen.queryByText(/^Сторінка/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Назад"}));
        await waitFor(() => expect(new URL(urls.at(-1)!).searchParams.get("page")).toBe("1"));
        expect(new URL(urls.at(-1)!).searchParams.get("to")).toBeNull();
    });

    it("keeps the previous rows on screen while the next page loads", async () => {
        let release: (() => void) | undefined;
        let call = 0;
        globalThis.fetch = vi.fn(async () => {
            call += 1;
            if (call === 2) await new Promise<void>(resolve => { release = resolve; });
            const page = call === 1 ? {Items: [item(1)], Total: 80} : {Items: [item(2)], Total: 80};
            return new Response(JSON.stringify({Status: {Code: 0}, Data: page}), {status: 200});
        }) as typeof fetch;
        renderJournal();
        await screen.findByText("user1@example.com");
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(release).toBeTruthy());
        expect(screen.getByText("user1@example.com")).toBeTruthy();
        release?.();
        await screen.findByText("user2@example.com");
        expect(screen.queryByText("user1@example.com")).toBeNull();
    });
});
