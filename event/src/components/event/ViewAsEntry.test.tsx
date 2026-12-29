// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";

const preview = vi.hoisted(() => ({start: vi.fn(), exiting: false, resetting: false}));
vi.mock("./ParticipantPreview", () => ({useParticipantPreview: () => preview}));
import {ViewEventEntry} from "./ViewAsEntry";

const PLAY = ["event.preview.participant", "event.labs.moderator-team.use"];
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const open = (keys: string[], canManage: boolean) => render(<ViewEventEntry eventID="e" registration={0} keys={keys} canManage={canManage} />);
const press = () => fireEvent.pointerDown(screen.getByRole("button", {name: "Переглянути як…"}), {button: 0, ctrlKey: false});

it("is one item that opens the two ways in, each with its line of help", () => {
    open(PLAY, true);
    press();
    expect(screen.getAllByRole("menuitem").map(item => item.textContent)).toEqual(["УчасникСторінки заходу очима учасника", "ДемонстраціяПоказ на демонстраційних модулях"]);
    expect(screen.getByRole("menuitem", {name: /^Учасник/}).getAttribute("href")).toBe("/challenges");
    fireEvent.click(screen.getByRole("menuitem", {name: /Демонстрація/}));
    expect(preview.start).toHaveBeenCalledWith("e", 0);
});

it("frames a row after a key only, not under the pointer", () => {
    open(PLAY, true);
    press();
    const menu = screen.getByRole("menu");
    expect(menu.hasAttribute("data-keys")).toBe(false);
    fireEvent.keyDown(menu, {key: "ArrowDown"});
    expect(menu.hasAttribute("data-keys")).toBe(true);
    fireEvent.pointerMove(menu);
    expect(menu.hasAttribute("data-keys")).toBe(false);
});

it("does the only thing the person may at once", () => {
    open(PLAY, false);
    expect(screen.getByRole("link", {name: "Переглянути як…"}).getAttribute("href")).toBe("/challenges");
    cleanup();
    // may show, may not play: no menu either
    open(["event.preview.participant"], true);
    fireEvent.click(screen.getByRole("button", {name: "Демонстрація"}));
    expect(preview.start).toHaveBeenCalledWith("e", 0);
    cleanup();
    open(["event.settings.read"], false);
    expect(screen.getByRole("link", {name: "Переглянути як…"}).getAttribute("href")).toBe("/");
});
