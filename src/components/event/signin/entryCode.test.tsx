// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";

const api = vi.hoisted(() => ({
    enabled: vi.fn(), signIn: vi.fn(), step: vi.fn(), complete: vi.fn(),
}));
vi.mock("@/api/entryCode", async original => ({...(await original() as object), getSignInCodeEnabled: () => api.enabled(), signInByCode: (code: string) => api.signIn(code), getProfileStep: () => api.step(), completeProfileStep: (input: unknown) => api.complete(input)}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));

import {EntryCodeError} from "@/api/entryCode";
import {codeCaret, formatEntryCode, isWholeEntryCode} from "./entryCodeText";
import {SignInWindow} from "./SignInWindow";
import {ProfileStepScreen} from "./ProfileStepScreen";
import {useCodeSignIn} from "./useCodeSignIn";

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(() => {cleanup(); vi.clearAllMocks(); document.documentElement.removeAttribute("data-cfg-terms-url");});

const show = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{node}</QueryClientProvider>);

describe("the code as it is typed", () => {
    it("goes to upper case, gets its dash and takes a pasted text", () => {
        expect(formatEntryCode("abcd")).toBe("ABCD");
        expect(formatEntryCode("abcde")).toBe("ABCD-E");
        expect(formatEntryCode(" abcd efgh \n")).toBe("ABCD-EFGH");
        expect(formatEntryCode("Код: ab-cd-ef-gh-jk")).toBe("ABCD-EFGH");
        expect(codeCaret("abcde", 5)).toBe(6);
        expect(codeCaret("ABCD-EFGH", 2)).toBe(2);
        expect(isWholeEntryCode("ABCD-EFG")).toBe(false);
        expect(isWholeEntryCode("ABCD-EFGH")).toBe(true);
    });
});

describe("the sign-in window", () => {
    const field = () => screen.getByLabelText("Код для входу") as HTMLInputElement;
    const submit = () => fireEvent.click(screen.getByRole("button", {name: "Увійти"}));

    it("keeps the problem beside the field: an unfinished code, a wrong one, too many tries with the time", async () => {
        show(<SignInWindow open onClose={() => {}} accountHref="https://id.example.test/sign-in" />);
        expect(screen.getByRole("link", {name: "Увійти з акаунтом"}).getAttribute("href")).toBe("https://id.example.test/sign-in");
        fireEvent.change(field(), {target: {value: "abc"}});
        submit();
        expect(field().getAttribute("aria-invalid")).toBe("true");
        expect(document.getElementById(field().getAttribute("aria-describedby")!)!.textContent).toContain("8 символів");
        expect(api.signIn).not.toHaveBeenCalled();

        api.signIn.mockRejectedValueOnce(new EntryCodeError(400, 446));
        fireEvent.change(field(), {target: {value: "abcdefgh"}});
        expect(field().value).toBe("ABCD-EFGH");
        expect(field().getAttribute("aria-invalid")).toBeNull();
        submit();
        expect(await screen.findByText("Код неправильний або вже не діє.")).toBeTruthy();
        expect(api.signIn).toHaveBeenCalledWith("ABCD-EFGH");

        api.signIn.mockRejectedValueOnce(new EntryCodeError(429, 428, 120));
        submit();
        expect(await screen.findByText(/Забагато спроб.*2 хв/)).toBeTruthy();
    });
});

function Link() {
    const signIn = useCodeSignIn(true);
    return <>
        <a href="https://id.example.test/sign-in" onClick={signIn.onClick}>Увійти</a>
        {signIn.accountHref && <SignInWindow open onClose={signIn.close} accountHref={signIn.accountHref} />}
    </>;
}

describe("a sign-in link", () => {
    it("opens the window with the switch on", async () => {
        api.enabled.mockResolvedValue(true);
        show(<Link />);
        await waitFor(() => expect(api.enabled).toHaveBeenCalled());
        expect(fireEvent.click(screen.getByRole("link", {name: "Увійти"}))).toBe(false);
        expect(await screen.findByLabelText("Код для входу")).toBeTruthy();
    });

    it("stays the link it was with the switch off", async () => {
        api.enabled.mockResolvedValue(false);
        show(<Link />);
        await waitFor(() => expect(api.enabled).toHaveBeenCalled());
        await new Promise(resolve => setTimeout(resolve, 0));
        // Not prevented: the browser follows the address.
        expect(fireEvent.click(screen.getByRole("link", {name: "Увійти"}))).toBe(true);
        expect(screen.queryByLabelText("Код для входу")).toBeNull();
    });
});

describe("the step of an unfinished account", () => {
    const event = {EventID: "e1"} as never;

    it("asks only for the empty name and names the documents with their links", async () => {
        document.documentElement.setAttribute("data-cfg-terms-url", "https://example.test/terms");
        api.step.mockResolvedValue({Required: true, FirstName: "Оля", LastName: "", Documents: ["terms", "privacy"]});
        api.complete.mockRejectedValue(new EntryCodeError(500));
        show(<ProfileStepScreen event={event} />);
        const lastName = await screen.findByLabelText("Прізвище");
        expect(screen.queryByLabelText("Імʼя")).toBeNull();
        expect(screen.getByRole("link", {name: "Умови користування"}).getAttribute("href")).toBe("https://example.test/terms");
        expect(screen.queryByRole("link", {name: "Політику конфіденційності"})).toBeNull();
        expect(screen.getByRole("button", {name: "Вийти"})).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Продовжити"}));
        expect(lastName.getAttribute("aria-invalid")).toBe("true");
        expect(api.complete).not.toHaveBeenCalled();
        fireEvent.change(lastName, {target: {value: " Бондар "}});
        fireEvent.click(screen.getByRole("button", {name: "Продовжити"}));
        await waitFor(() => expect(api.complete).toHaveBeenCalledWith({FirstName: "Оля", LastName: "Бондар", AcceptedDocuments: ["terms", "privacy"]}));
        expect(await screen.findByText("Не вдалося зберегти. Спробуйте ще раз.")).toBeTruthy();
    });
});
