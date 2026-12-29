// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {NotificationPreview} from "./NotificationPreview";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import type {ManageInAppTemplateInput} from "@/api/manageNotifications";

vi.mock("@/api/manageEmailTemplates", () => ({previewManageEmailTemplate: vi.fn().mockResolvedValue({Subject: "Subject", Preheader: "", HTML: "<p>Letter</p>"})}));
afterEach(cleanup);

const template: ManageInAppTemplateInput = {NotificationType: "broadcast", Title: "Message", Body: "Body", TitleEn: "", BodyEn: "", Link: "", Icon: "bell", Tone: "neutral", AccentColor: "", Surface: "", AutoDismissMs: null, Actions: [], Dismissible: true};
const event = {EventID: "e", Name: "CTF"} as PublicEventInfo;
const input = {NotificationType: "broadcast", Subject: "Subject", Preheader: "", Body: [{type: "divider"}], Styling: {}};
const tab = (name: string) => screen.getByRole("tab", {name});
const open = (name: string) => fireEvent.mouseDown(tab(name), {button: 0, ctrlKey: false});

describe("notification preview channels", () => {
    it("shows one panel at a time and keeps the chosen letter width", async () => {
        render(<NotificationPreview email={{event, input}} inApp={{template, values: {}}}/>);
        expect(screen.getAllByRole("tab").map(item => item.textContent)).toEqual(["Лист", "Стрічка сповіщень", "Спливаюче повідомлення"]);
        expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
        const frame = await screen.findByTitle("Перегляд листа");
        fireEvent.click(screen.getByRole("button", {name: /Телефон/}));
        open("Спливаюче повідомлення");
        expect(screen.getByRole("tabpanel").querySelector(".ib-head-popin")).toBeTruthy();
        open("Лист");
        expect(screen.getByTitle("Перегляд листа")).toBe(frame);
        expect((frame as HTMLIFrameElement).style.width).toBe("390px");
    });

    it("opens a message on the site larger and returns to the same channel", () => {
        render(<NotificationPreview inApp={{template, values: {}}}/>);
        open("Спливаюче повідомлення");
        fireEvent.click(screen.getByRole("button", {name: "Збільшити перегляд"}));
        const dialog = screen.getByRole("dialog");
        expect(dialog.querySelector(".ib-head-popin")).toBeTruthy();
        fireEvent.keyDown(within(dialog).getAllByRole("button")[0], {key: "Escape"});
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(tab("Спливаюче повідомлення").getAttribute("aria-selected")).toBe("true");
    });

    it("a letter alone needs no tabs and says why it cannot be shown", () => {
        render(<NotificationPreview email={{event, input: null, invalidMessage: "Немає теми"}}/>);
        expect(screen.queryByRole("tab")).toBeNull();
        expect(screen.getByText("Немає теми")).toBeTruthy();
    });
});
