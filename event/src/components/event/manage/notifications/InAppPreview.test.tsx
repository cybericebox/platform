// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import type {ManageInAppTemplateInput} from "@/api/manageNotifications";
import {InAppPreview} from "./InAppPreview";

afterEach(cleanup);

const template: ManageInAppTemplateInput = {
    NotificationType: "participant.event.start_reminder", Title: "Скоро старт {{.event_name}}", Body: "Починаємо <strong>{{.start_at}}</strong>", TitleEn: "", BodyEn: "",
    Link: "/", Icon: "calendar", Tone: "info", AccentColor: "", Surface: "inbox", AutoDismissMs: 6000,
    Actions: [{label: "До заходу", href: "https://example.com"}], Dismissible: true,
};
const values = {event_name: "CTF 2027", start_at: "10:00"};

describe("InAppPreview", () => {
    it("draws the inbox card with sample values and how long the pop-in stays", () => {
        const {container} = render(<InAppPreview template={template} values={values}/>);
        expect(screen.getByText("Скоро старт CTF 2027")).toBeTruthy();
        expect(container.querySelector("strong")?.textContent).toBe("10:00");
        expect(screen.getByRole("link", {name: "До заходу"})).toBeTruthy();
        expect(screen.getByText("Спливна картка · 6 с")).toBeTruthy();
        expect(container.querySelector(".ib-head-popin")).toBeNull();
    });

    it("draws the pop-in on its own surface", () => {
        const {container} = render(<InAppPreview template={template} values={values} surface="toast"/>);
        const popIn = container.querySelector(".ib-head-popin")!;
        expect(popIn.textContent).toContain("Скоро старт CTF 2027");
        expect(popIn.textContent).toContain("Відкрити");
    });

    it("escapes sample values and never links an unsafe address", () => {
        const {container} = render(<InAppPreview template={{...template, Actions: [{label: "Ой", href: "javascript:alert(1)"}]}} values={{...values, start_at: "<img src=x onerror=alert(1)>"}}/>);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByRole("link", {name: "Ой"}).getAttribute("href")).toBe("#");
    });
});
