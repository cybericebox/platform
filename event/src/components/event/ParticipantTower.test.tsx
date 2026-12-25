// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {ParticipantFrame, towerClock} from "./ParticipantTower";

// Storage of the functional category is allowed here: these tests are about what is kept.
vi.mock("@/utils/consent", async importOriginal => ({...await importOriginal<typeof import("@/utils/consent")>(), functionalAllowed: () => true}))

const route = vi.hoisted(() => ({pathname: "/challenges"}));
vi.mock("next/navigation", () => ({usePathname: () => route.pathname, useRouter: () => ({push: vi.fn()})}));
vi.mock("./EventNavigation", () => ({AccountMenu: ({tower}: {tower?: {team: string | null}}) => <button type="button" className="ib-tower__who">Person {tower?.team}</button>}));
vi.mock("@/components/user-menus/InboxButton", () => ({InboxButton: () => <button type="button" className="ib-tower__item">Сповіщення 3</button>}));
vi.mock("./vpn/EventVpn", () => ({VpnTowerItem: () => <button type="button" className="ib-tower__item">VPN</button>}));

const event = {
    EventID: "01900000-0000-7000-8000-000000000001", Tag: "test", Name: "Cup",
    StartTime: "2026-09-28T10:00:00Z", FinishTime: "2026-09-28T18:00:00Z", Status: 2,
    Participation: 1, Registration: 1, CanViewResults: true, CanViewParticipants: false,
    PreviewDescription: "", PreviewPicture: "", LogoURL: "", FaviconURL: "",
    ShowStartCountdown: true, ShowFinishCountdown: true, FinishCountdownMinutes: 10,
    Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1},
} satisfies PublicEventInfo;
const participant = {event, participantInfo: {Participation: 1, CanViewResults: true} as never, ownTeam: {Name: "Night Shift"} as never};

function frame(team = participant, forms: {State: string}[] = []) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
    client.setQueryData(["event-navigation-pages", event.EventID, true], [
        {Slug: "rules", Title: "Rules", NavigationOrder: 20}, {Slug: "about", Title: "About", NavigationOrder: 10},
    ]);
    client.setQueryData(["event-pending-forms", event.EventID], forms);
    return render(<QueryClientProvider client={client}><ParticipantFrame event={event} participant={team}><p>Page</p></ParticipantFrame></QueryClientProvider>);
}

beforeEach(() => { window.localStorage.clear(); vi.useFakeTimers({toFake: ["Date"]}); vi.setSystemTime(new Date("2026-09-28T13:41:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("towerClock", () => {
    it("shows the time left while the event runs", () => expect(towerClock(event, Date.parse("2026-09-28T13:41:00Z"))).toBe("04:19:00"));
    it("is silent before the start, after the finish and without a finish", () => {
        expect(towerClock(event, Date.parse("2026-09-28T09:00:00Z"))).toBeNull();
        expect(towerClock(event, Date.parse("2026-09-28T18:00:00Z"))).toBeNull();
        expect(towerClock({...event, FinishTime: null}, Date.parse("2026-09-28T13:00:00Z"))).toBeNull();
    });
});

describe("ParticipantFrame", () => {
    it("holds the tasks, the team, the organizer pages, notifications, VPN and the person, and no results item", () => {
        frame();
        const menu = screen.getByRole("complementary");
        expect(menu.textContent).toContain("Cup");
        expect(screen.getByRole("link", {name: "Завдання"}).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", {name: "Команда"}).getAttribute("href")).toBe("/participation");
        expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(expect.arrayContaining(["/about", "/rules"]));
        expect(screen.getByRole("button", {name: "Сповіщення 3"})).toBeTruthy();
        expect(screen.getByRole("button", {name: "VPN"})).toBeTruthy();
        expect(screen.getByRole("button", {name: /Person Night Shift/})).toBeTruthy();
        expect(screen.queryByRole("link", {name: "Результати"})).toBeNull();
        expect(menu.textContent).not.toMatch(/бал|місце/i);
    });
    it("has the forms item only for a person with forms, counting those that wait for them", () => {
        const forms = (items: {State: string}[]) => frame(participant, items);
        forms([]);
        expect(screen.queryByRole("link", {name: /Форми/})).toBeNull();
        cleanup();
        forms([{State: "pending"}, {State: "returned"}, {State: "submitted"}]);
        expect(screen.getByRole("link", {name: /Форми/}).getAttribute("href")).toBe("/forms");
        expect(screen.getByRole("link", {name: /Форми/}).textContent).toBe("Форми2");
    });
    it("has the results item after the tasks only when the participant may see the results", () => {
        const info = (extra: object) => ({...participant, participantInfo: {Participation: 1, CanViewResults: true, ResultsAvailability: "available", ResultsPage: "", ResultsPageOwn: false, ...extra} as never});
        frame(info({}));
        const hrefs = screen.getAllByRole("link").map(link => link.getAttribute("href"));
        expect(hrefs.indexOf("/scoreboard")).toBe(hrefs.indexOf("/challenges") + 1);
        cleanup();
        frame(info({ResultsAvailability: "hidden"}));
        expect(screen.queryByRole("link", {name: "Результати"})).toBeNull();
        cleanup();
        frame(info({ResultsPage: "about", ResultsPageOwn: true}));
        expect(screen.queryByRole("link", {name: "Результати"})).toBeNull();
        expect(screen.getAllByRole("link", {name: "About"})).toHaveLength(1);
    });
    it("orders the organizer pages by their navigation order", () => {
        frame();
        const hrefs = screen.getAllByRole("link").map(link => link.getAttribute("href"));
        expect(hrefs.indexOf("/about")).toBeLessThan(hrefs.indexOf("/rules"));
    });
    it("calls the team «Participation» when the event is not played in teams", () => {
        frame({...participant, participantInfo: {Participation: 0} as never});
        expect(screen.getByRole("link", {name: "Участь"})).toBeTruthy();
    });
    it("collapses to the rail and remembers it", () => {
        const {container} = frame();
        const shell = container.querySelector(".ib-event-shell")!;
        fireEvent.click(screen.getByRole("button", {name: "Згорнути меню"}));
        expect(shell.classList.contains("is-collapsed")).toBe(true);
        expect(window.localStorage.getItem("cib_tower_collapsed")).toBe("1");
        fireEvent.click(screen.getByRole("button", {name: "Розгорнути меню"}));
        expect(shell.classList.contains("is-collapsed")).toBe(false);
    });
    it("opens the phone menu as an overlay, leaves the page inert and closes on Esc and on a link", () => {
        const {container} = frame();
        const shell = container.querySelector(".ib-event-shell")!;
        fireEvent.click(screen.getByRole("button", {name: "Відкрити меню"}));
        expect(shell.classList.contains("is-drawer-open")).toBe(true);
        expect(container.querySelector("main")!.hasAttribute("inert")).toBe(true);
        fireEvent.keyDown(document, {key: "Escape"});
        expect(shell.classList.contains("is-drawer-open")).toBe(false);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити меню"}));
        fireEvent.click(screen.getByRole("link", {name: "About"}));
        expect(shell.classList.contains("is-drawer-open")).toBe(false);
        expect(container.querySelector("main")!.hasAttribute("inert")).toBe(false);
    });
    it("keeps the drawer open while the person uses the window or the menu drawn over it", () => {
        frame();
        fireEvent.click(screen.getByRole("button", {name: "Відкрити меню"}));
        const layer = document.body.appendChild(Object.assign(document.createElement("div"), {className: "ib-head"}));
        fireEvent.pointerDown(layer);
        expect(screen.getByRole("button", {name: "Закрити меню", expanded: true})).toBeTruthy();
        layer.remove();
    });
    it("shows the page next to the menu", () => {
        frame();
        expect(screen.getByRole("main").textContent).toBe("Page");
    });
});
