// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
vi.mock("next/navigation", () => ({usePathname: () => "/manage/notifications/settings", useRouter: () => ({push: () => undefined, replace: () => undefined})}));
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("./ManagerShell", () => ({useManager: () => ({event: {EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Name: "CTF 2027", Participation: 0, LogoURL: null}, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {MailSettingsPanel} from "./MailSettingsPanel";
import {ManualDraftProvider} from "./manualDraft";

const party = {Name: "", Address: ""};
function settings(patch: Record<string, unknown> = {}) {
    return {
        Identity: {Sender: party, ReplyTo: party}, Inherited: {Sender: party, ReplyTo: party},
        SMTP: {Host: "smtp.uni.edu", Port: 587, TLSMode: "starttls", Username: "mailer", PasswordSet: true, UpdatedAt: null, MaxPerSecond: null, DailyQuota: null},
        PlatformConfigured: true,
        Limits: {PerSecond: 0, DailyQuota: 0, PerSecondSource: "none", DailyQuotaSource: "none", Used24h: 0},
        ...patch,
    };
}

function mockApi(initial: unknown) {
    const puts: unknown[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PUT" && String(input).endsWith("/mail/smtp")) {
            puts.push(JSON.parse(String(init.body)));
            return new Response(JSON.stringify({Status: {Code: 0}, Data: initial}), {status: 200});
        }
        return new Response(JSON.stringify({Status: {Code: 0}, Data: initial}), {status: 200});
    }) as typeof fetch;
    return puts;
}

function renderPanel() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><MailSettingsPanel /></QueryClientProvider>);
}

describe("Event mail: SMTP limits", () => {
    afterEach(cleanup);

    it("shows both limit fields as plain number fields without spinners", async () => {
        mockApi(settings());
        renderPanel();
        const perSecond = await screen.findByLabelText("Максимум листів за секунду") as HTMLInputElement;
        const daily = screen.getByLabelText("Ліміт листів на добу") as HTMLInputElement;
        expect(perSecond.type).toBe("text");
        expect(daily.type).toBe("text");
        expect(perSecond.value).toBe("");
        expect(perSecond.placeholder).toBe("Без обмеження");
    });

    it("prefills the saved limits and shows the daily usage", async () => {
        mockApi(settings({
            SMTP: {Host: "smtp.uni.edu", Port: 587, TLSMode: "starttls", Username: "", PasswordSet: false, UpdatedAt: null, MaxPerSecond: 14, DailyQuota: 50000},
            Limits: {PerSecond: 14, DailyQuota: 50000, PerSecondSource: "saved", DailyQuotaSource: "saved", Used24h: 1200},
        }));
        renderPanel();
        expect((await screen.findByLabelText("Максимум листів за секунду") as HTMLInputElement).value).toBe("14");
        expect((screen.getByLabelText("Ліміт листів на добу") as HTMLInputElement).value).toBe("50000");
        expect(screen.getByTestId("mail-quota-used").textContent).toBe("За останні 24 години надіслано: 1200 з 50000.");
    });

    it("saves the typed limits, a fractional rate included", async () => {
        const puts = mockApi(settings());
        renderPanel();
        fireEvent.change(await screen.findByLabelText("Максимум листів за секунду"), {target: {value: "0,5"}});
        fireEvent.change(screen.getByLabelText("Ліміт листів на добу"), {target: {value: "50000"}});
        const smtpForm = screen.getByLabelText("Максимум листів за секунду").closest("form")!;
        fireEvent.submit(smtpForm);
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0]).toMatchObject({Host: "smtp.uni.edu", MaxPerSecond: 0.5, DailyQuota: 50000});
    });

    it("blocks saving a zero limit and says why", async () => {
        const puts = mockApi(settings());
        renderPanel();
        fireEvent.change(await screen.findByLabelText("Ліміт листів на добу"), {target: {value: "0"}});
        expect(await screen.findByText("Ліміт листів на добу має бути цілим числом більше нуля.")).toBeTruthy();
        fireEvent.submit(screen.getByLabelText("Ліміт листів на добу").closest("form")!);
        expect(puts).toHaveLength(0);
    });
});

describe("Event mail: saving without blinking", () => {
    afterEach(cleanup);

    function mockPending(mode: "ok" | "error") {
        const gate: {release?: () => void} = {};
        globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === "PUT") {
                await new Promise<void>(resolve => { gate.release = resolve; });
                if (mode === "error") return new Response(JSON.stringify({Status: {Code: 1, Message: "fail"}}), {status: 500});
            }
            return new Response(JSON.stringify({Status: {Code: 0}, Data: settings()}), {status: 200});
        }) as typeof fetch;
        return gate;
    }

    it("shows the chosen encryption at once and keeps every control enabled during a pending save", async () => {
        const gate = mockPending("ok");
        renderPanel();
        const host = await screen.findByLabelText(/^Хост/) as HTMLInputElement;
        fireEvent.change(host, {target: {value: "smtp.other.edu"}});
        fireEvent.submit(host.closest("form")!);
        await waitFor(() => expect(gate.release).toBeTruthy());
        const encryption = screen.getByRole("button", {name: "Шифрування"});
        expect((encryption as HTMLButtonElement).disabled).toBe(false);
        expect(host.disabled).toBe(false);
        expect((screen.getByLabelText(/^Користувач/) as HTMLInputElement).disabled).toBe(false);
        fireEvent.pointerDown(encryption, {button: 0, ctrlKey: false});
        fireEvent.click(await screen.findByRole("menuitemradio", {name: "TLS (465)"}));
        expect((screen.getByLabelText(/^Порт/) as HTMLInputElement).value).toBe("465");
        expect(screen.getByRole("button", {name: "Шифрування"}).textContent).toContain("TLS (465)");
        gate.release?.();
    });

    it("keeps the typed values when a save fails", async () => {
        const gate = mockPending("error");
        renderPanel();
        const host = await screen.findByLabelText(/^Хост/) as HTMLInputElement;
        fireEvent.change(host, {target: {value: "smtp.other.edu"}});
        fireEvent.submit(host.closest("form")!);
        await waitFor(() => expect(gate.release).toBeTruthy());
        gate.release?.();
        await waitFor(() => expect((screen.getAllByRole("button", {name: "Зберегти"}).at(-1) as HTMLButtonElement).disabled).toBe(false));
        expect(host.value).toBe("smtp.other.edu");
        const failure = host.closest("form")!.querySelector(".event-manage-section__actions [role='alert']");
        expect(failure?.textContent).toBeTruthy();
    });
});

it("shows a failed SMTP check as a human line with the raw server text as details", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST" && String(input).endsWith("/mail/smtp/test")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {Sent: false, Error: "dial tcp 10.0.0.1:587: i/o timeout"}}), {status: 200});
        return new Response(JSON.stringify({Status: {Code: 0}, Data: settings()}), {status: 200});
    }) as typeof fetch;
    renderPanel();
    fireEvent.click(await screen.findByRole("button", {name: "Перевірити підключення"}));
    expect(await screen.findByText("Не вдалося зʼєднатися з SMTP-сервером")).toBeTruthy();
    expect(screen.getByText("dial tcp 10.0.0.1:587: i/o timeout").closest("details")).not.toBeNull();
});

it("does not show or submit SMTP Save for equivalent normalized values", async () => {
    const puts = mockApi(settings({SMTP: {...settings().SMTP, DailyQuota: 10}}));
    renderPanel();
    const username = await screen.findByLabelText(/^Користувач/);
    fireEvent.change(username, {target: {value: " mailer "}});
    fireEvent.change(screen.getByLabelText("Ліміт листів на добу"), {target: {value: "10.0"}});
    for (const save of screen.getAllByRole("button", {name: "Зберегти"})) expect(save).toHaveProperty("disabled", true);
    fireEvent.submit(username.closest("form")!);
    expect(puts).toHaveLength(0);
});

it("links simultaneous SMTP errors to their own fields and clears only corrected errors", async () => {
    mockApi(settings());
    renderPanel();
    const host = await screen.findByLabelText(/^Хост/);
    const port = screen.getByLabelText(/^Порт/);
    const quota = screen.getByLabelText("Ліміт листів на добу");
    fireEvent.change(host, {target: {value: "bad host"}});
    fireEvent.change(port, {target: {value: "0"}});
    fireEvent.change(quota, {target: {value: "0"}});
    for (const control of [host, port, quota]) {
        expect(control.getAttribute("aria-invalid")).toBe("true");
        const issue = document.getElementById(control.getAttribute("aria-describedby")!);
        expect(issue?.getAttribute("role")).toBe("alert");
        expect(control.closest(".event-manage-field")?.contains(issue)).toBe(true);
    }
    fireEvent.change(host, {target: {value: "smtp.example.test"}});
    expect(host.getAttribute("aria-invalid")).toBeNull();
    expect(port.getAttribute("aria-invalid")).toBe("true");
});

describe("Event mail: the SMTP password and the browser draft", () => {
    beforeEach(cleanup); // the tests above this block leave their forms mounted
    afterEach(() => {cleanup(); window.sessionStorage.clear();});

    const retype = "Пароль не зберігається в чернетці. Введіть його ще раз.";
    const renderDrafted = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <ManualDraftProvider userID="user-a" eventID="event-a"><MailSettingsPanel /></ManualDraftProvider>
    </QueryClientProvider>);
    const stored = () => Object.entries({...window.sessionStorage}).filter(([key]) => key.includes("mail-smtp"));
    const password = () => document.getElementById("mail-smtp-password") as HTMLInputElement;

    it("never writes the typed password and says after a reload that it has to be typed again", async () => {
        mockApi(settings());
        const first = renderDrafted();
        fireEvent.change(await screen.findByLabelText(/^Хост/), {target: {value: "smtp.other.edu"}});
        fireEvent.change(password(), {target: {value: "typed-secret"}});
        expect(password().value).toBe("typed-secret");
        expect(stored()).toHaveLength(1);
        expect(JSON.stringify({...window.sessionStorage})).not.toContain("typed-secret");
        expect(screen.queryByText(retype)).toBeNull();
        first.unmount();

        renderDrafted();
        expect((await screen.findByLabelText(/^Хост/) as HTMLInputElement).value).toBe("smtp.other.edu");
        expect(password().value).toBe("");
        expect(screen.getByText(retype)).toBeTruthy();
        fireEvent.change(password(), {target: {value: "again"}});
        expect(screen.queryByText(retype)).toBeNull();
    });

    it("cleans a record written before, which still holds the password", async () => {
        mockApi(settings());
        const first = renderDrafted();
        fireEvent.change(await screen.findByLabelText(/^Хост/), {target: {value: "smtp.other.edu"}});
        const [key, raw] = stored()[0];
        first.unmount();
        const record = JSON.parse(raw);
        window.sessionStorage.setItem(key, JSON.stringify({...record, value: {...record.value, password: "old-secret"}}));

        renderDrafted();
        expect(await screen.findByText(retype)).toBeTruthy();
        expect(password().value).toBe("");
        expect(JSON.stringify({...window.sessionStorage})).not.toContain("old-secret");
    });
});

describe("Event mail: the two ways of sending", () => {
    beforeEach(() => {cleanup(); window.sessionStorage.clear();});

    it("shows the server and the check only for an own SMTP", async () => {
        mockApi(settings({SMTP: null}));
        renderPanel();
        expect(await screen.findByRole("radio", {name: "Пошта платформи"})).toHaveProperty("ariaChecked", "true");
        expect(screen.queryByLabelText(/^Хост/)).toBeNull();
        expect(screen.queryByRole("button", {name: "Перевірити підключення"})).toBeNull();
        fireEvent.click(screen.getByRole("radio", {name: "Власний SMTP"}));
        expect(screen.getByLabelText(/^Хост/)).toBeTruthy();
        expect(screen.getByRole("button", {name: "Перевірити підключення"})).toBeTruthy();
    });

    it("asks before dropping a saved server, and says that a password is saved without showing one", async () => {
        HTMLDialogElement.prototype.showModal = function () {this.setAttribute("open", "");};
        HTMLDialogElement.prototype.close = function () {this.removeAttribute("open");};
        mockApi(settings());
        renderPanel();
        expect((await screen.findByLabelText(/^Пароль/)).getAttribute("placeholder")).toBe("Збережено");
        fireEvent.click(screen.getByRole("radio", {name: "Пошта платформи"}));
        expect(await screen.findByRole("alertdialog")).toBeTruthy();
    });

    it("speaks of your SMTP at the sender address only when an own SMTP is chosen", async () => {
        mockApi(settings({SMTP: null}));
        renderPanel();
        await screen.findByLabelText("Адреса", {selector: "#mail-sender-address"});
        const help = () => document.body.textContent ?? "";
        expect(help()).not.toContain("вашого SMTP");
        fireEvent.click(screen.getByRole("radio", {name: "Власний SMTP"}));
        await waitFor(() => expect(help()).toContain("вашого SMTP"));
    });

    it("warns that nothing is sent when neither way is set up", async () => {
        mockApi(settings({SMTP: null, PlatformConfigured: false}));
        renderPanel();
        expect((await screen.findByRole("alert")).textContent).toContain("листи не надсилаються");
        expect(screen.getByText("Зараз не налаштована")).toBeTruthy();
        expect(screen.queryByText("Нічого налаштовувати не треба.")).toBeNull();
    });
});

it("offers «Скасувати» as soon as another way of sending is chosen", async () => {
    mockApi(settings({SMTP: null}));
    renderPanel();
    fireEvent.click(await screen.findByRole("radio", {name: "Власний SMTP"}));
    fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
    expect((screen.getByRole("radio", {name: "Власний SMTP"}) as HTMLInputElement).getAttribute("aria-checked") ?? String((screen.getByRole("radio", {name: "Власний SMTP"}) as HTMLInputElement).checked)).toBe("false");
    expect(screen.queryByRole("button", {name: "Скасувати"})).toBeNull();
});
