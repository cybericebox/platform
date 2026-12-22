// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {ConsentBanner} from "./ConsentBanner";
import {openConsentSettings} from "@/utils/consent";

// jsdom (localhost) rejects a parent-domain cookie, so these tests use a host-only one.
beforeEach(() => vi.stubEnv("NEXT_PUBLIC_DOMAIN", "localhost"));

afterEach(() => {
    vi.unstubAllEnvs();
    cleanup();
    document.cookie = "cib_consent=; path=/; max-age=0";
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", {name}));

describe("ConsentBanner", () => {
    it("banner: 'Accept all' grants analytics and hides", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        expect(screen.getByRole("dialog")).toBeTruthy();
        click("Прийняти всі");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.cookie).toContain("cib_consent=analytics:granted");
    });

    it("'Necessary only' refuses in one click", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        click("Лише необхідні");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.cookie).toContain("cib_consent=analytics:denied");
    });

    it("the policy link carries the cfg-cookies class (hidden when no cookie page is set) and the href it is given", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="https://example.test/cookies" />);
        const link = document.querySelector("a.cfg-cookies");
        expect(link?.getAttribute("href")).toBe("https://example.test/cookies");
        click("Налаштувати");
        expect(document.querySelector("p.cfg-cookies")).not.toBeNull();
    });

    it("customize → save choice with analytics off (the default)", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        click("Налаштувати");
        const dialog = screen.getByRole("dialog");
        expect(document.activeElement).toBe(dialog);
        const [necessary, functional, analytics] = screen.getAllByRole("switch") as HTMLInputElement[];
        expect(functional.checked).toBe(false);
        expect(necessary.checked && necessary.disabled).toBe(true);
        expect(analytics.checked).toBe(false);
        click("Зберегти вибір");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.cookie).toContain("cib_consent=analytics:denied");
    });

    it("customize → save choice with analytics on", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        click("Налаштувати");
        fireEvent.click(screen.getAllByRole("switch")[2]);
        click("Зберегти вибір");
        expect(document.cookie).toContain("cib_consent=analytics:granted");
    });

    it("the panel has only 'Save choice' and 'Accept all'; saving with analytics off drops _ga", () => {
        document.cookie = "_ga=GA1.1.1; path=/";
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        click("Налаштувати");
        expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Зберегти вибір", "Прийняти всі"]);
        expect(screen.queryByRole("button", {name: "Відхилити всі"})).toBeNull();
        click("Зберегти вибір");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.cookie).toContain("cib_consent=analytics:denied");
        expect(document.cookie).not.toMatch(/(^|; )_ga=/);
    });

    it("Esc never consents: on the panel it steps back to the banner", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        click("Налаштувати");
        fireEvent.keyDown(screen.getByRole("dialog"), {key: "Escape"});
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(document.cookie).not.toContain("cib_consent");
    });

    it("stays hidden once a choice exists; settings open the panel, Esc closes it unchanged", () => {
        document.cookie = "cib_consent=analytics:granted,functional:denied; path=/";
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies" />);
        expect(screen.queryByRole("dialog")).toBeNull();
        act(() => openConsentSettings());
        const dialog = screen.getByRole("dialog");
        expect(document.activeElement).toBe(dialog);
        expect((screen.getAllByRole("switch")[2] as HTMLInputElement).checked).toBe(true);
        fireEvent.keyDown(dialog, {key: "Escape"});
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.cookie).toContain("cib_consent=analytics:granted");
    });

    it("asks without GA too (the functional category), with no analytics switch", () => {
        render(<ConsentBanner gaId="" policyHref="/cookies" />);
        click("Налаштувати");
        expect(screen.queryByText("Аналітика")).toBeNull();
        expect(screen.getAllByRole("switch")).toHaveLength(2);
        click("Зберегти вибір");
        expect(document.cookie).toContain("cib_consent=analytics:denied,functional:denied");
    });

    it("the policy link opens a new tab and keeps the panel and its unsaved toggles", () => {
        render(<ConsentBanner gaId="G-TEST" policyHref="/cookies"/>);
        click("Налаштувати");
        fireEvent.click(screen.getAllByRole("switch")[2]);
        const link = screen.getByRole("link", {name: "Політика файлів cookie (відкриється в новій вкладці)"});
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toContain("noopener");
        fireEvent.click(link);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect((screen.getAllByRole("switch")[2] as HTMLInputElement).checked).toBe(true);
        expect(document.cookie).not.toContain("cib_consent");
    });
});

describe("ConsentBanner without GA", () => {
    it("opens the panel on request once a choice exists", () => {
        document.cookie = "cib_consent=analytics:denied,functional:denied; path=/";
        render(<ConsentBanner policyHref="/cookies" />);
        expect(screen.queryByRole("dialog")).toBeNull();
        act(() => openConsentSettings());
        expect(screen.getByRole("dialog")).toBeTruthy();
    });
});
