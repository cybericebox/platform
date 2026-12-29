// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {ParticipantFrame, towerClock, towerClockShort} from "./ParticipantTower";

// Storage of the functional category is allowed here: these tests are about what is kept.
vi.mock("@/utils/consent", async importOriginal => ({...await importOriginal<typeof import("@/utils/consent")>(), functionalAllowed: () => true}))

const route = vi.hoisted(() => ({pathname: "/challenges", desktop: false}));
vi.mock("@/utils/useMediaQuery", () => ({useMediaQuery: () => route.desktop}));
vi.mock("next/navigation", () => ({usePathname: () => route.pathname, useRouter: () => ({push: vi.fn()})}));
const staff = vi.hoisted(() => ({on: false}));
vi.mock("./useStaffAccess", () => ({useStaffAccess: () => ({staff: staff.on})}));
vi.mock("./useManageAccess", () => ({useManageAccess: () => ({data: {CanManage: true}, pending: false})}));
vi.mock("./EventNavigation", () => ({AccountMenu: () => <button type="button">Person</button>}));
vi.mock("@ui/user-menus/InboxButton", () => ({InboxButton: () => <button type="button" className="ib-admin-side__item">Сповіщення 3</button>}));
vi.mock("./vpn/EventVpn", () => ({useEventVpn: () => ({available: true, ready: true, connected: true, openVpn: () => {}}), vpnConnectionState: () => "connected", VpnConnectionIcon: () => null}));

const event = {
    EventID: "01900000-0000-7000-8000-000000000001", Tag: "test", Name: "Cup",
    StartTime: "2026-09-28T10:00:00Z", FinishTime: "2026-09-28T18:00:00Z", Status: 2,
    Participation: 1, Registration: 1, CanViewResults: true, CanViewParticipants: false,
    PreviewDescription: "", PreviewPicture: "", LogoURL: "", FaviconURL: "",
    ShowStartCountdown: true, ShowFinishCountdown: true, FinishCountdownMinutes: 10,
    Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1},
} satisfies PublicEventInfo;
const participant = {event, participantInfo: {Participation: 1, CanViewResults: true} as never, ownTeam: {Name: "Night Shift"} as never};

function frame(team = participant, forms: {State: string}[] = [], seed: (client: QueryClient) => void = () => {}) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
    client.setQueryData(["event-navigation-pages", event.EventID, true], [
        {Slug: "rules", Title: "Rules", NavigationOrder: 20}, {Slug: "about", Title: "About", NavigationOrder: 10},
    ]);
    client.setQueryData(["event-pending-forms", event.EventID], forms);
    seed(client);
    return render(<QueryClientProvider client={client}><ParticipantFrame event={event} participant={team}><p>Page</p></ParticipantFrame></QueryClientProvider>);
}

beforeEach(() => { route.desktop = false; window.localStorage.clear(); vi.useFakeTimers({toFake: ["Date"]}); vi.setSystemTime(new Date("2026-09-28T13:41:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

// jsdom is 1024 wide, a tablet, where the menu starts as icons: these cases are of a wide screen.
beforeEach(() => {vi.stubGlobal("matchMedia", (query: string) => ({matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {}}));});
describe("towerClock", () => {
    it("counts whole days on the folded menu from two days on", () => expect(towerClockShort({StartTime: "2026-09-28T10:00:00Z", FinishTime: "2026-10-02T18:00:00Z"}, Date.parse("2026-09-28T13:41:00Z"))).toBe("4 дні"));
    it("shows the time left while the event runs", () => expect(towerClock(event, Date.parse("2026-09-28T13:41:00Z"))).toBe("04:19:00"));
    it("is silent before the start, after the finish and without a finish", () => {
        expect(towerClock(event, Date.parse("2026-09-28T09:00:00Z"))).toBeNull();
        expect(towerClock(event, Date.parse("2026-09-28T18:00:00Z"))).toBeNull();
        expect(towerClock({...event, FinishTime: null}, Date.parse("2026-09-28T13:00:00Z"))).toBeNull();
    });
});

describe("ParticipantFrame", () => {
    it("draws the menu whole: no item while the organisers' pages are still on their way", () => {
        vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
        frame(participant, [], client => client.removeQueries({queryKey: ["event-navigation-pages"]}));
        expect(document.querySelectorAll("nav .ib-admin-side__item")).toHaveLength(0);
        cleanup();
        frame();
        expect(document.querySelectorAll("nav .ib-admin-side__item").length).toBeGreaterThan(3);
        vi.unstubAllGlobals();
    });
    it("has the panel's foot for staff: the view first with no line over it, then the panel and the inbox each under a line", () => {
        const names = () => [...document.querySelector(".ib-admin-side__foot")!.children].flatMap(child => child.classList.contains("contents") ? [...child.firstElementChild!.children] : [child]).map(child => child.tagName === "HR" ? "-" : child.textContent).filter(Boolean);
        staff.on = true;
        frame();
        expect(names()).toEqual(["Демонстрація", "-", "До налаштувань заходу", "-", "VPN", "Сповіщення 3", "Person"]);
        expect(document.querySelector(".ib-admin-side__foot")!.classList.contains("is-ruled")).toBe(true);
        staff.on = false;
        cleanup();
        frame();
        expect(names()).toEqual(["-", "VPN", "Сповіщення 3", "Person"]);
    });
    it("marks a page that waits for consent and frozen results", () => {
        const results = {...participant, participantInfo: {Participation: 1, CanViewResults: true, ResultsAvailability: "available", ResultsPage: "", ResultsPageOwn: false} as never};
        frame(results, [], client => {
            client.setQueryData(["event-page-awaits", event.EventID, "rules"], true);
            client.setQueryData(["event-page-awaits", event.EventID, "about"], false);
            client.setQueryData(["event-participation-stats", event.EventID, "own"], {Frozen: true, Rank: 0, Points: 0, Solved: 0, Team: {Solves: [], Members: []}, Me: {}, Timeline: []});
        });
        expect(screen.getByRole("img", {name: "Потрібна згода"}).closest("a")?.getAttribute("href")).toBe("/rules");
        expect(screen.getByRole("img", {name: "Результати заморожено"}).closest("a")?.getAttribute("href")).toBe("/scoreboard");
    });
    it("counts to the end of the running part, naming it when there are several", () => {
        const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
        client.setQueryData(["event-navigation-pages", event.EventID, true], []);
        client.setQueryData(["event-pending-forms", event.EventID], []);
        client.setQueryData(["event-own-challenges", event.EventID], {
            Stages: [{ID: "one", Name: "", OpensAt: null, ClosesAt: "2026-09-28T15:00:00Z", State: "open"}],
            CurrentStage: {ID: "one", Name: "", OpensAt: null, EndsAt: "2026-09-28T15:00:00Z", Last: false}, NextOpensAt: null,
        });
        render(<QueryClientProvider client={client}><ParticipantFrame event={{...event, FinishTime: null}} participant={{...participant, ownTeam: {Name: "Night Shift", Formed: true} as never}}><p>Page</p></ParticipantFrame></QueryClientProvider>);
        const menu = screen.getByRole("complementary");
        expect(menu.textContent).toContain("Частина 1 закінчиться через");
        expect(screen.getAllByRole("timer")[0].textContent).toBe("01:19:00");
    });
    it("holds the tasks, the team, the organizer pages, notifications, VPN and the person, and no results item", () => {
        frame();
        const menu = screen.getByRole("complementary");
        expect(menu.textContent).toContain("Cup");
        expect(screen.getByRole("link", {name: "Завдання"}).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", {name: "Моя участь"}).getAttribute("href")).toBe("/team");
        expect(screen.queryByRole("link", {name: "Команда"})).toBeNull();
        expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(expect.arrayContaining(["/about", "/rules"]));
        expect(screen.getByRole("button", {name: "Сповіщення 3"})).toBeTruthy();
        expect(screen.getByRole("button", {name: "VPN"})).toBeTruthy();
        expect(screen.getByRole("button", {name: /Person/})).toBeTruthy();
        // The head names the event and counts its time: no team, no points, no place.
        expect(menu.textContent).not.toContain("Night Shift");
        expect(menu.textContent).toContain("Захід закінчиться через");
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
    it("has no team item when the event is not played in teams", () => {
        frame({...participant, participantInfo: {Participation: 0} as never});
        expect(screen.getByRole("link", {name: "Моя участь"}).getAttribute("href")).toBe("/profile");
    });
    it("folds to icons on a wide screen and remembers it", () => {
        route.desktop = true;
        frame();
        fireEvent.click(screen.getByRole("button", {name: "Згорнути меню"}));
        expect(screen.getByRole("complementary").hasAttribute("data-folded")).toBe(true);
        expect(window.localStorage.getItem("cib_tower_collapsed")).toBe("1");
        fireEvent.click(screen.getByRole("button", {name: "Розгорнути меню"}));
        expect(screen.getByRole("complementary").hasAttribute("data-folded")).toBe(false);
    });
    it("keeps the time on the folded menu in a few characters, the whole of it in the label", () => {
        route.desktop = true;
        frame();
        fireEvent.click(screen.getByRole("button", {name: "Згорнути меню"}));
        const clock = screen.getByRole("timer", {name: "Захід закінчиться через 04:19:00"});
        expect(clock.textContent).toBe("04:19");
    });
    it("opens the phone menu as an overlay, leaves the page inert and closes on Esc and on a link", () => {
        const {container} = frame();
        const shell = container.querySelector(".ib-admin-shell")!;
        fireEvent.click(screen.getByRole("button", {name: "Відкрити меню", expanded: false}));
        expect(shell.classList.contains("is-drawer-open")).toBe(true);
        expect(container.querySelector("main")!.hasAttribute("inert")).toBe(true);
        fireEvent.keyDown(document, {key: "Escape"});
        expect(shell.classList.contains("is-drawer-open")).toBe(false);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити меню"}));
        fireEvent.click(screen.getByRole("link", {name: "About"}));
        expect(shell.classList.contains("is-drawer-open")).toBe(false);
        expect(container.querySelector("main")!.hasAttribute("inert")).toBe(false);
    });
    it("shows the page next to the menu", () => {
        frame();
        expect(screen.getByRole("main").textContent).toBe("Page");
    });
});
