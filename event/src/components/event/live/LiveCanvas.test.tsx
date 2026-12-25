// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render} from "@testing-library/react";
import {defaultLiveLayout, type LiveLayout, type LiveWidget} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {LiveCanvas, liveChartLegend, liveTaskColumns} from "./LiveCanvas";
import {liveSampleResults} from "./liveSample";
import type {ManageResultsSnapshot} from "@/api/manageResults";
import type {LiveStage} from "./liveStages";
import en from "../../../../messages/en.json";
import uk from "../../../../messages/uk.json";

vi.mock("./LiveQR", () => ({LiveQR: () => null}));
afterEach(() => {cleanup(); vi.useRealTimers(); vi.unstubAllGlobals();});

// jsdom has no layout: every observed box reports this size, so the fit-based blocks render.
function stubBoxes(width = 1200, height = 400) {
    vi.stubGlobal("ResizeObserver", class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element) {this.callback([{target, contentRect: {width, height}} as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);}
        unobserve() {}
        disconnect() {}
    });
}

const now = Date.UTC(2026, 8, 29, 12);
const event = {
    EventID: "01900000-0000-7000-8000-000000000001", Name: "Кібер-захід", StartTime: new Date(now - 3600_000).toISOString(), FinishTime: new Date(now + 5025_000).toISOString(),
    Participation: 1, LogoURL: "", Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1},
} as unknown as PublicEventInfo;
const only = (widget: Partial<LiveWidget> & Pick<LiveWidget, "type">): LiveLayout => ({...defaultLiveLayout(), widgets: [{id: "w", x: 1, y: 1, w: 4, h: 2, props: {}, ...widget}]});

async function mount(layout: LiveLayout, sample = false, {results, stages, on = event}: {results?: ManageResultsSnapshot; stages?: LiveStage[]; on?: PublicEventInfo} = {}) {
    vi.useFakeTimers({now});
    const view = render(<LiveCanvas layout={layout} event={on} stages={stages} results={results ?? (sample ? liveSampleResults(now) : undefined)} sample={sample} />);
    await act(async () => {vi.advanceTimersByTime(1000);});
    return view;
}

const teamID = (index: number) => `01900000-0000-7000-8000-${String(index).padStart(12, "0")}`;
function board(count: number, freeze?: string): ManageResultsSnapshot {
    return {
        Revision: 1, TotalTeams: count,
        Freeze: {BannerText: "", BannerLevel: "warning" as const, Enabled: !!freeze, FrozenAt: freeze ?? null, FinishAt: null, OpenedAt: null, Active: !!freeze, Applied: !!freeze},
        Display: {ChartEnabled: true, ChartTeams: 10, RowsLimit: null},
        Scoreboard: Array.from({length: count}, (_, index) => ({Rank: index + 1, TeamID: teamID(index + 1), TeamName: `Команда ${index + 1}`, Points: (count - index) * 100, Solved: 1})),
        Timeline: [],
    };
}

describe("live canvas widgets", () => {
    it("shows the timer with its caption and seconds by default", async () => {
        const {container} = await mount(only({type: "timer"}));
        expect(container.querySelector(".live-timer small")?.textContent).toBe("До завершення");
        expect(container.querySelector(".live-timer strong")?.textContent).toMatch(/^01:23:4\d$/);
    });

    it("hides the caption and the seconds when switched off", async () => {
        const {container} = await mount(only({type: "timer", props: {showLabel: false, showSeconds: false}}));
        expect(container.querySelector(".live-timer small")).toBeNull();
        expect(container.querySelector(".live-timer strong")?.textContent).toBe("01:23");
    });

    it("fills the table, recent solves and logos with sample data", async () => {
        const layout: LiveLayout = {...defaultLiveLayout(), widgets: [
            {id: "t", type: "table", x: 1, y: 1, w: 4, h: 4, props: {rowsPerPage: 5}},
            {id: "s", type: "solves", x: 5, y: 1, w: 4, h: 4, props: {rows: 3}},
            {id: "l", type: "logos", x: 1, y: 5, w: 4, h: 1, props: {mode: "fixed"}},
        ]};
        const {container} = await mount(layout, true);
        expect(container.querySelectorAll(".live-table tbody tr")).toHaveLength(5);
        expect(container.querySelectorAll(".live-solves li")).toHaveLength(3);
        expect(container.querySelectorAll(".live-logos img").length).toBeGreaterThan(0);
    });

    it("shows the centered empty state without results", async () => {
        const {container} = await mount(only({type: "table", w: 4, h: 4}), false, {results: board(0)});
        expect(container.querySelector(".live-list .ib-empty")).not.toBeNull();
    });

    // The empty state shows when the board has no visible teams (teams with 0 points are listed), so it names that condition.
    it("says there are no teams on the board yet in the empty table and chart", async () => {
        const table = await mount(only({type: "table", w: 4, h: 4}), false, {results: board(0)});
        expect(table.container.querySelector(".live-list .ib-empty")?.textContent).toContain("Команд на табло поки немає.");
        table.unmount();
        const chart = await mount(only({type: "chart", w: 6, h: 4}), false, {results: board(0)});
        expect(chart.container.querySelector(".ib-empty")?.textContent).toContain("Графік зʼявиться, щойно на табло будуть команди.");
        expect(en["live.table.empty"]).toBe("No teams on the board yet.");
        expect(en["live.chart.empty"]).toBe("The chart appears as soon as there are teams on the board.");
    });

    it("says participants, not teams, in the empty table and chart of an individual event", async () => {
        const solo = {...event, Participation: 0} as PublicEventInfo;
        const table = await mount(only({type: "table", w: 4, h: 4}), false, {results: board(0), on: solo});
        expect(table.container.querySelector(".live-list .ib-empty")?.textContent).toContain("Учасників на табло поки немає.");
        table.unmount();
        const chart = await mount(only({type: "chart", w: 6, h: 4}), false, {results: board(0), on: solo});
        expect(chart.container.querySelector(".ib-empty")?.textContent).toContain("Графік зʼявиться, щойно на табло будуть учасники.");
    });

    // A table that starts after the podium is empty while 1-3 teams stand on the podium: it must not say the board has none.
    it("says there are no other teams when every team is on the podium", async () => {
        const {container} = await mount(only({type: "table", w: 4, h: 4, props: {offset: 3}}), false, {results: board(2)});
        expect(container.querySelector(".live-list .ib-empty")?.textContent).toContain("Інших команд на табло поки немає.");
    });

    it("says there are no other participants when every participant of an individual event is on the podium", async () => {
        const solo = {...event, Participation: 0} as PublicEventInfo;
        const {container} = await mount(only({type: "table", w: 4, h: 4, props: {offset: 3}}), false, {results: board(2), on: solo});
        expect(container.querySelector(".live-list .ib-empty")?.textContent).toContain("Інших учасників на табло поки немає.");
    });

    // The owner's approved texts: one key per format, no "teams (participants)" wording built into one string.
    it("keeps a separate team and participant text for each empty state, in uk and en", () => {
        const texts = {
            "live.chart.empty": ["Графік зʼявиться, щойно на табло будуть команди.", "The chart appears as soon as there are teams on the board."],
            "live.chart.emptyParticipants": ["Графік зʼявиться, щойно на табло будуть учасники.", "The chart appears as soon as there are participants on the board."],
            "live.table.empty": ["Команд на табло поки немає.", "No teams on the board yet."],
            "live.table.emptyParticipants": ["Учасників на табло поки немає.", "No participants on the board yet."],
            "live.table.emptyAfterPodium": ["Інших команд на табло поки немає.", "No other teams on the board yet."],
            "live.table.emptyAfterPodiumParticipants": ["Інших учасників на табло поки немає.", "No other participants on the board yet."],
        } as const;
        for (const [key, [ukText, enText]] of Object.entries(texts)) {
            expect(uk[key as keyof typeof uk]).toBe(ukText);
            expect(en[key as keyof typeof en]).toBe(enText);
        }
    });

    it("shows the event logo in data blocks until the first results arrive", async () => {
        const {container} = await mount(only({type: "table", w: 4, h: 4}));
        expect(container.querySelector(".live-widget > .event-block-state .event-loading-logo")).not.toBeNull();
        expect(container.querySelector(".ib-empty")).toBeNull();
    });

    it("names the current stage and counts to its end", async () => {
        const stages = [{Name: "Частина 1", OpensAt: new Date(now - 600_000).toISOString(), ClosesAt: new Date(now + 1800_000).toISOString()}];
        const {container} = await mount(only({type: "timer"}), false, {stages});
        expect(container.querySelector(".live-timer small")?.textContent).toBe("До кінця: Частина 1");
        expect(container.querySelector(".live-timer strong")?.textContent).toMatch(/^29:5\d$/);
    });

    it("shows 'Finished' instead of zeros after the finish", async () => {
        const finished = {...event, FinishTime: new Date(now - 60_000).toISOString()} as PublicEventInfo;
        const {container} = await mount(only({type: "timer"}), false, {on: finished});
        expect(container.querySelector(".live-timer strong")?.textContent).toBe("Завершено");
        expect(container.textContent).not.toContain("00:00:00");
    });

    it("shows the freeze badge at the timer, or in the title without a timer", async () => {
        const frozen = board(3, new Date(now - 600_000).toISOString());
        const withTimer = await mount({...defaultLiveLayout()}, false, {results: frozen});
        expect(withTimer.container.querySelector(".live-timer .live-freeze")?.textContent).toMatch(/^Заморожено о \d\d:\d\d$/);
        expect(withTimer.container.querySelector(".live-title .live-freeze")).toBeNull();
        cleanup();
        const noTimer = await mount({...defaultLiveLayout(), widgets: defaultLiveLayout().widgets.filter(item => item.type !== "timer")}, false, {results: frozen});
        expect(noTimer.container.querySelector(".live-title .live-freeze")).not.toBeNull();
    });

    it("pins the top 3, fills the last page and shows the page range", async () => {
        const layout = only({type: "table", w: 4, h: 6, props: {rowsPerPage: 10, pageSeconds: 10}});
        const {container} = await mount(layout, false, {results: board(15)});
        const rows = [...container.querySelectorAll(".live-table tbody tr")].map(row => row.querySelector("td")?.textContent);
        expect(rows).toHaveLength(10);
        expect(rows.slice(0, 3)).toEqual(["1", "2", "3"]);
        expect(container.querySelector(".live-list__range")?.textContent).toMatch(/^(1–10|9–15) з 15$/);
        expect(container.querySelector(".live-list__progress")).not.toBeNull();
    });

    it("hides a logos block that has no logo at all", async () => {
        const {container} = await mount(only({type: "logos", props: {mode: "fixed", title: "Партнери"}}));
        expect(container.querySelector(".live-logos")).toBeNull();
        expect(container.textContent).not.toContain("Партнери");
    });

    it("never puts the event logo into an organizers block without logos", async () => {
        const withLogo = {...event, LogoURL: "/api/events/e/logo/l"} as PublicEventInfo;
        const {container} = await mount(only({type: "logos", props: {mode: "fixed", title: "Організатори"}}), false, {on: withLogo});
        expect(container.querySelector(".live-logos")).toBeNull();
    });

    it("drops a logo that does not load, and the block when none is left", async () => {
        const items = [{src: "/api/events/e/content-images/a"}, {src: "/api/events/e/content-images/b"}];
        const {container} = await mount(only({type: "logos", props: {mode: "fixed", title: "Партнери", items}}));
        expect(container.querySelectorAll(".live-logo")).toHaveLength(2);
        await act(async () => {fireEvent.error(container.querySelectorAll(".live-logo img")[0]);});
        expect(container.querySelectorAll(".live-logo")).toHaveLength(1);
        await act(async () => {fireEvent.error(container.querySelector(".live-logo img")!);});
        expect(container.querySelector(".live-logos")).toBeNull();
    });

    it("recolours monochrome logos by a filter, not a cross-origin mask", async () => {
        const {container} = await mount(only({type: "logos", props: {mode: "fixed", color: "mono", items: [{src: "/api/events/e/content-images/a"}]}}));
        const logo = container.querySelector(".live-logo") as HTMLElement;
        expect(logo.closest(".live-logos--mono")).not.toBeNull();
        expect(logo.getAttribute("style") ?? "").not.toMatch(/mask/i);
    });

    it("keeps logos in their own colours unless one colour is chosen, and never recolours one with a background", async () => {
        const items = [{src: "/api/events/e/content-images/a"}, {src: "/api/events/e/content-images/b", opaque: true}];
        const own = await mount(only({type: "logos", props: {mode: "fixed", items}}));
        expect(own.container.querySelector(".live-logos--mono")).toBeNull();
        cleanup();
        const mono = await mount(only({type: "logos", props: {mode: "fixed", color: "mono", items}}));
        expect(mono.container.querySelector(".live-logos--mono")).not.toBeNull();
        const images = [...mono.container.querySelectorAll(".live-logo img")];
        expect(images.map(image => image.classList.contains("is-opaque"))).toEqual([false, true]);
    });

    it("hides the title logo tile when the logo does not load", async () => {
        const withLogo = {...event, LogoURL: "/api/events/e/logo/l"} as PublicEventInfo;
        const {container} = await mount(only({type: "title"}), false, {on: withLogo});
        expect(container.querySelector(".live-title__logo")).not.toBeNull();
        await act(async () => {fireEvent.error(container.querySelector(".live-title__logo img")!);});
        expect(container.querySelector(".live-title__logo")).toBeNull();
    });
});

describe("live canvas blocks of step 2", () => {
    it("puts places 2-1-3 on the podium, the winner in the middle and tallest", async () => {
        stubBoxes();
        const {container} = await mount(only({type: "podium", w: 12, h: 3}), false, {results: board(5)});
        const tiles = [...container.querySelectorAll(".live-podium__tile")];
        expect(tiles.map(tile => tile.querySelector(".live-podium__place")?.textContent)).toEqual(["2", "1", "3"]);
        expect(tiles[1].classList.contains("is-lead")).toBe(true);
        expect((tiles[1] as HTMLElement).style.height).toBe("100%");
        expect(container.querySelector(".live-podium h2")).toBeNull();
        expect(tiles[0].querySelector(".live-podium__points")?.textContent).toBe("400");
    });

    it("hides the podium points and shows the centered empty state without teams", async () => {
        stubBoxes();
        const hidden = await mount(only({type: "podium", w: 12, h: 3, props: {showPoints: false}}), false, {results: board(3)});
        expect(hidden.container.querySelector(".live-podium__points")).toBeNull();
        cleanup();
        const empty = await mount(only({type: "podium", w: 12, h: 3}), false, {results: board(0)});
        expect(empty.container.querySelector(".live-podium .ib-empty")).not.toBeNull();
    });

    it("shows the chosen facts as values over labels", async () => {
        stubBoxes();
        const {container} = await mount(only({type: "facts", w: 8, h: 2, props: {items: ["teams", "start"]}}), false, {results: {...board(12), Tasks: 30}});
        const values = [...container.querySelectorAll(".live-facts dd")].map(item => item.textContent);
        expect(values[0]).toBe("12");
        expect(values[1]).toMatch(/^\d\d:\d\d$/);
        expect([...container.querySelectorAll(".live-facts dt")].map(item => item.textContent)[0]).toBe("команд");
    });

    it("lists the stages with the running one marked, and can drop the done ones", async () => {
        const stages = [
            {Name: "Частина 1", OpensAt: new Date(now - 7200_000).toISOString(), ClosesAt: new Date(now - 3600_000).toISOString()},
            {Name: "Частина 2", OpensAt: new Date(now - 600_000).toISOString(), ClosesAt: new Date(now + 1800_000).toISOString()},
            {Name: "Частина 3", OpensAt: new Date(now + 3600_000).toISOString(), ClosesAt: new Date(now + 7200_000).toISOString()},
        ];
        const all = await mount(only({type: "stages", w: 4, h: 4}), false, {stages});
        expect([...all.container.querySelectorAll(".live-stages li")].map(item => item.className)).toEqual(["is-done", "is-now", "is-next"]);
        cleanup();
        const ahead = await mount(only({type: "stages", w: 4, h: 4, props: {showDone: false}}), false, {stages});
        expect(ahead.container.querySelectorAll(".live-stages li")).toHaveLength(2);
    });

    it("shows the clock of the screen", async () => {
        const {container} = await mount(only({type: "clock", w: 3, h: 1, props: {label: "Київ"}}));
        expect(container.querySelector(".live-clock small")?.textContent).toBe("Київ");
        expect(container.querySelector(".live-clock strong")?.textContent).toMatch(/^\d\d:\d\d$/);
    });

    it("hides a caption or replaces its text", async () => {
        const hidden = await mount(only({type: "table", w: 4, h: 4, props: {showCaption: false}}), false, {results: board(3)});
        expect(hidden.container.querySelector(".live-list h2")).toBeNull();
        cleanup();
        const own = await mount(only({type: "table", w: 4, h: 4, props: {caption: "Рейтинг"}}), false, {results: board(3)});
        expect(own.container.querySelector(".live-list h2")?.textContent).toBe("Рейтинг");
    });

    it("scales the text of one block by its own size", async () => {
        const {container} = await mount({...defaultLiveLayout(), widgets: [
            {id: "big", type: "table", x: 1, y: 1, w: 4, h: 4, props: {textSize: "xl"}},
            {id: "plain", type: "table", x: 5, y: 1, w: 4, h: 4, props: {}},
        ]}, false, {results: board(3)});
        const [big, plain] = [...container.querySelectorAll(".live-widget")] as HTMLElement[];
        expect(big.style.getPropertyValue("--live-u")).toContain("* 1.45");
        expect(plain.style.getPropertyValue("--live-u")).toBe("");
    });

    it("splits a wide table into two columns and starts after the podium", async () => {
        const {container} = await mount(only({type: "table", w: 12, h: 4, props: {columns: 2, offset: 3, limit: 8, rowsPerPage: 4}}), false, {results: board(20)});
        const columns = [...container.querySelectorAll(".live-table-columns > .live-table")];
        expect(columns).toHaveLength(2);
        expect(columns.map(column => [...column.querySelectorAll("tbody tr")].map(row => row.querySelector("td")?.textContent))).toEqual([["4", "5", "6", "7"], ["8", "9", "10", "11"]]);
    });

    it("turns the timer into an accent tile in its last minutes, then drops the label", async () => {
        const target = (seconds: number) => ({type: "timer" as const, props: {source: "custom", target: new Date(now + 1000 + seconds * 1000).toISOString(), lastMinutes: 5}});
        const urgent = await mount(only(target(240)));
        expect(urgent.container.querySelector(".live-timer--urgent small")).not.toBeNull();
        cleanup();
        const final = await mount(only(target(30)));
        expect(final.container.querySelector(".live-timer--final")).not.toBeNull();
        expect(final.container.querySelector(".live-timer small")).toBeNull();
    });

    it("shows an own text at zero, or nothing", async () => {
        const passed = {source: "custom", target: new Date(now - 60_000).toISOString()};
        const text = await mount(only({type: "timer", props: {...passed, atZero: "text", zeroText: "Здаємо роботи"}}));
        expect(text.container.querySelector(".live-timer strong")?.textContent).toBe("Здаємо роботи");
        cleanup();
        const hidden = await mount(only({type: "timer", props: {...passed, atZero: "hide"}}));
        expect(hidden.container.querySelector(".live-timer strong")).toBeNull();
    });

    it("paints the initials circles in the team colours of the chart; teams below the top 15 are «others»", async () => {
        stubBoxes(1200, 2400);
        const layout: LiveLayout = {...defaultLiveLayout(), widgets: [
            {id: "c", x: 1, y: 1, w: 4, h: 2, type: "chart", props: {lines: 15}},
            {id: "t", x: 5, y: 1, w: 4, h: 6, type: "table", props: {showInitials: true, rowsPerPage: 20}},
        ]};
        const {container} = await mount(layout, false, {results: board(17)});
        const lines = [...container.querySelectorAll(".live-chart__plot svg g")].map(group => group.querySelectorAll("path")[1].getAttribute("stroke"));
        const circles = [...container.querySelectorAll<HTMLElement>(".live-table__avatar")].map(item => item.style.getPropertyValue("--live-avatar"));
        expect(circles.length).toBe(17);
        expect(new Set(circles.slice(0, 15))).toEqual(new Set(lines));
        expect(circles.slice(15)).toEqual(["var(--ib-live-other)", "var(--ib-live-other)"]);
    });

    it("draws up to 15 chart lines, each in its team colour over a halo", async () => {
        const legend = liveChartLegend(liveSampleResults(now), 25, "#211A52");
        expect(legend.size).toBe(15);
        expect(new Set(legend.values()).size).toBe(15);
        stubBoxes(1200, 800);
        const {container} = await mount(only({type: "chart", w: 8, h: 6, props: {lines: 20}}), true);
        const groups = [...container.querySelectorAll(".live-chart__plot svg g")];
        expect(groups.length).toBe(15);
        const lines = groups.map(group => group.querySelectorAll("path")[1].getAttribute("stroke"));
        expect(new Set(lines).size).toBe(15);
        expect(new Set(groups.map(group => group.querySelector("path")!.getAttribute("stroke"))).size).toBe(1);
    });

    it("moves the chart and counts the points up to new results", async () => {
        stubBoxes(1200, 800);
        const layout: LiveLayout = {...defaultLiveLayout(), widgets: [
            {id: "c", type: "chart", x: 1, y: 1, w: 8, h: 6, props: {lines: 5}},
            {id: "t", type: "table", x: 9, y: 1, w: 4, h: 6, props: {}},
        ]};
        const solve = (team: number, points: number, minutes: number) => ({EventTeamID: teamID(team), EventChallengeID: teamID(100 + minutes), ChallengeName: "x", Points: points, SolvedAt: new Date(now - minutes * 60_000).toISOString()});
        const before = {...board(3), Timeline: [solve(1, 300, 50), solve(2, 200, 40), solve(3, 100, 30)]};
        const after: ManageResultsSnapshot = {...before, Revision: 2, Timeline: [...before.Timeline, solve(3, 800, 10)],
            Scoreboard: [{...before.Scoreboard[2], Rank: 1, Points: 900}, {...before.Scoreboard[0], Rank: 2}, {...before.Scoreboard[1], Rank: 3}]};
        const view = await mount(layout, false, {results: before});
        const paths = () => [...view.container.querySelectorAll(".live-chart__plot svg g")].map(group => group.querySelectorAll("path")[1].getAttribute("d")).join("|");
        const points = () => [...view.container.querySelectorAll("td.live-table__points")].map(cell => cell.textContent);
        view.rerender(<LiveCanvas layout={layout} event={event} results={after} />);
        await act(async () => {vi.advanceTimersByTime(120);});
        const moving = paths();
        const leader = Number(points()[0]?.replace(/\D/g, ""));
        expect(leader).toBeGreaterThan(100);
        expect(leader).toBeLessThan(900);
        await act(async () => {vi.advanceTimersByTime(1500);});
        expect(points()).toEqual(["900", "300", "200"]);
        expect(paths()).not.toBe(moving);
        const settled = paths();
        await act(async () => {vi.advanceTimersByTime(500);});
        expect(paths()).toBe(settled);
    });

    it("shows the whole screen in capitals when the screen asks for it", async () => {
        const plain = await mount(only({type: "timer"}));
        expect(plain.container.querySelector(".live-canvas--upper")).toBeNull();
        cleanup();
        const layout = only({type: "timer"});
        const upper = await mount({...layout, screen: {...layout.screen, uppercase: true}});
        expect(upper.container.querySelector(".live-canvas")?.classList.contains("live-canvas--upper")).toBe(true);
    });

    it("previews a scene at a moment of its state", async () => {
        vi.useFakeTimers({now});
        const view = render(<LiveCanvas layout={only({type: "timer"})} event={event} nowOffset={-2 * 3600_000} />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        // Two hours back is before the start: the timer counts to it.
        expect(view.container.querySelector(".live-timer small")?.textContent).toBe("До початку");
    });

    it("keeps the stage time line at the caption floor with many stages", async () => {
        stubBoxes(400, 400);
        const stages = Array.from({length: 8}, (_, index) => ({Name: `Частина ${index + 1}`, OpensAt: new Date(now + index * 3600_000).toISOString(), ClosesAt: new Date(now + (index + 0.9) * 3600_000).toISOString()}));
        const {container} = await mount(only({type: "stages", w: 4, h: 6}), false, {stages});
        const lines = [...container.querySelectorAll(".live-stages small")] as HTMLElement[];
        expect(lines).toHaveLength(8);
        lines.forEach(line => expect(parseFloat(line.style.fontSize)).toBeGreaterThanOrEqual(18));
        expect(parseFloat((container.querySelector(".live-stages") as HTMLElement).style.fontSize)).toBeGreaterThanOrEqual(20);
    });

    it("leaves the points out of the first solves", async () => {
        const results = {...board(2), Timeline: [{EventTeamID: teamID(1), EventChallengeID: teamID(90), ChallengeName: "Web: Login", Points: 100, SolvedAt: new Date(now - 60_000).toISOString()}]};
        const first = await mount(only({type: "solves", w: 4, h: 3, props: {mode: "first"}}), false, {results});
        expect(first.container.querySelector(".live-solves li b")).toBeNull();
        expect(first.container.querySelector(".live-solves li strong")?.textContent).toBe("Команда 1");
        expect(first.container.querySelector(".live-solves li em")?.textContent).toBe("Web: Login");
        cleanup();
        const recent = await mount(only({type: "solves", w: 4, h: 3}), false, {results});
        expect(recent.container.querySelector(".live-solves li b")?.textContent).toBe("+100");
    });

    it("counts only the places a limited table shows in its page range", async () => {
        const {container} = await mount(only({type: "table", w: 4, h: 6, props: {limit: 20, rowsPerPage: 10, pinTop: 0}}), false, {results: board(47)});
        expect(container.querySelector(".live-list__range")?.textContent).toMatch(/ з 20$/);
    });
});

describe("a screen brand", () => {
    it("paints the screen with its own colours and picture", async () => {
        stubBoxes();
        const layout = {...only({type: "title"}), brand: {background: "#102030", text: "#F0F0F0", accent: "#FFCC00", image: "https://example.com/a.png", shade: 60}};
        const {container} = await mount(layout);
        const canvas = container.querySelector(".live-canvas") as HTMLElement;
        expect(canvas.className).toContain("live-canvas--branded");
        expect(canvas.style.getPropertyValue("--live-bg")).toBe("#102030");
        expect(canvas.style.getPropertyValue("--live-accent")).toBe("#FFCC00");
        expect(canvas.style.backgroundImage).toContain("https://example.com/a.png");
    });

    it("looks as before without a brand", async () => {
        stubBoxes();
        const {container} = await mount(only({type: "title"}));
        const canvas = container.querySelector(".live-canvas") as HTMLElement;
        expect(canvas.className).not.toContain("live-canvas--branded");
        expect(canvas.style.getPropertyValue("--live-bg")).toBe("");
    });

    it("shows its own logo in the title", async () => {
        stubBoxes();
        const layout = {...only({type: "title"}), brand: {logo: "https://example.com/logo.png"}};
        const {container} = await mount(layout);
        expect(container.querySelector(".live-title__logo img")?.getAttribute("src")).toBe("https://example.com/logo.png");
    });
});

describe("a phone", () => {
    it("stacks the blocks in reading order and sizes them by the width", async () => {
        stubBoxes(390, 2000);
        const layout: LiveLayout = {...defaultLiveLayout(), widgets: [
            {id: "b", type: "table", x: 9, y: 2, w: 4, h: 6, props: {}},
            {id: "a", type: "title", x: 1, y: 1, w: 9, h: 1, props: {}},
            {id: "c", type: "chart", x: 1, y: 2, w: 8, h: 6, props: {}},
        ]};
        vi.useFakeTimers({now});
        const {container} = render(<LiveCanvas layout={layout} event={event} stack results={liveSampleResults(now)} sample />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        const canvas = container.querySelector(".live-canvas") as HTMLElement;
        expect(canvas.className).toContain("live-canvas--stack");
        expect(canvas.style.getPropertyValue("--live-u")).toContain("100cqw");
        const blocks = [...canvas.querySelectorAll<HTMLElement>(".live-widget")];
        expect(blocks.map(block => block.className.match(/live-widget--(title|chart|table)/)?.[1])).toEqual(["title", "chart", "table"]);
    });
});

describe("chart time labels", () => {
    // The hidden label (the width probe) is 60 px wide; the plot is as wide as the test says.
    function stubPlot(width: number) {
        vi.stubGlobal("ResizeObserver", class {
            constructor(private readonly callback: ResizeObserverCallback) {}
            observe(target: Element) {
                const probe = target.classList.contains("live-chart__probe");
                this.callback([{target, contentRect: {width: probe ? 60 : width, height: probe ? 18 : 300}} as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
            }
            unobserve() {}
            disconnect() {}
        });
    }
    const labels = (container: HTMLElement) => container.querySelectorAll(".live-chart__time:not(.live-chart__probe)").length;

    it("keeps only the labels that do not touch each other", async () => {
        const widget = only({type: "chart", w: 8, h: 4});
        stubPlot(1400);
        expect(labels((await mount(widget, true)).container)).toBe(5);
        cleanup();
        stubPlot(700);
        expect(labels((await mount(widget, true)).container)).toBe(3);
        cleanup();
        stubPlot(300);
        expect(labels((await mount(widget, true)).container)).toBeLessThanOrEqual(2);
        cleanup();
        stubPlot(110);
        expect(labels((await mount(widget, true)).container)).toBe(1);
    });

    it("lists the names under the plot when a narrow block cannot hold them beside it", async () => {
        const widget = only({type: "chart", w: 8, h: 4});
        stubPlot(340);
        const narrow = (await mount(widget, true)).container;
        expect(narrow.querySelectorAll(".live-chart__label")).toHaveLength(0);
        expect(narrow.querySelectorAll(".live-chart__legend li").length).toBeGreaterThan(0);
        cleanup();
        stubPlot(1400);
        const wide = (await mount(widget, true)).container;
        expect(wide.querySelector(".live-chart__legend")).toBeNull();
        expect(wide.querySelectorAll(".live-chart__label").length).toBeGreaterThan(0);
    });
});

describe("a table on a page (the reader finds their team)", () => {
    const tableLayout = (props: Record<string, unknown> = {}) => only({type: "table", w: 12, h: 8, props: {rowsPerPage: 10, ...props}});
    const rowIDs = (container: HTMLElement) => [...container.querySelectorAll("tbody tr")].map(row => row.getAttribute("data-row"));

    async function mountReader(layout: LiveLayout, results: ManageResultsSnapshot, ownTeamID: string | null, stack = false) {
        stubBoxes(1600, 700);
        vi.useFakeTimers({now});
        const view = render(<LiveCanvas layout={layout} event={event} results={results} stack={stack} reader={{ownTeamID}} />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        return view;
    }

    it("turns pages by hand, never by itself, and keeps the own team below a page it is not on", async () => {
        const {container} = await mountReader(tableLayout(), board(32), teamID(25));
        const first = rowIDs(container);
        expect(first.slice(0, 10)).toEqual(Array.from({length: 10}, (_, index) => teamID(index + 1)));
        expect(first.at(-1)).toBe(teamID(25));
        expect(container.querySelector("tr.is-own-below")).not.toBeNull();
        await act(async () => {vi.advanceTimersByTime(60_000);});
        expect(rowIDs(container).slice(0, 10)).toEqual(first.slice(0, 10));
        expect(container.querySelector(".live-list__range")?.textContent).toBe("1–10 з 32");
        expect((container.querySelector("button[aria-label='Попередні місця']") as HTMLButtonElement).disabled).toBe(true);
        await act(async () => {fireEvent.click(container.querySelector("button[aria-label='Наступні місця']")!);});
        // The top places stay pinned over the page (the table's own setting): places 11–17 follow them.
        expect(container.querySelector(".live-list__range")?.textContent).toBe("11–17 з 32");
        expect(rowIDs(container).slice(3, 10)).toEqual(Array.from({length: 7}, (_, index) => teamID(index + 11)));
    });

    it("marks the own team on its page and adds no second row", async () => {
        const {container} = await mountReader(tableLayout(), board(32), teamID(3));
        expect(rowIDs(container)).toHaveLength(10);
        expect(container.querySelectorAll("tr.is-own")).toHaveLength(1);
        expect(container.querySelector("tr.is-own-below")).toBeNull();
    });

    it("gives a phone the whole list within the limit, with no pager", async () => {
        const {container} = await mountReader(tableLayout({limit: 20}), board(32), teamID(25), true);
        expect(rowIDs(container).slice(0, 20)).toEqual(Array.from({length: 20}, (_, index) => teamID(index + 1)));
        expect(rowIDs(container).at(-1)).toBe(teamID(25));
        expect(container.querySelector(".live-list__pager")).toBeNull();
    });

    it("withholds the own points: no row below, a dash in the row", async () => {
        const results = {...board(32), Display: {ChartEnabled: true, ChartTeams: 10, RowsLimit: null, OwnPointsHidden: true}};
        results.Scoreboard = results.Scoreboard.map(team => team.TeamID === teamID(25) ? {...team, Rank: 0, Points: 0} : team);
        const {container} = await mountReader(tableLayout({rowsPerPage: 30}), results, teamID(25));
        expect(container.querySelector("tr.is-own-below")).toBeNull();
        const own = container.querySelector("tr.is-own")!;
        expect([...own.querySelectorAll("td")].filter(cell => cell.textContent === "–")).toHaveLength(2);
    });

    it("a hall screen still turns the pages by itself", async () => {
        const {container} = await mount(tableLayout(), false, {results: board(32)});
        const first = rowIDs(container);
        await act(async () => {vi.advanceTimersByTime(10_000);});
        expect(rowIDs(container)).not.toEqual(first);
        expect(container.querySelector(".live-list__pager")).toBeNull();
    });
});

describe("the overall rating in a table", () => {
    const partA = "00000000-0000-4000-8000-000000000901", partB = "00000000-0000-4000-8000-000000000902";
    const withRating = (): ManageResultsSnapshot => ({
        ...board(3),
        Rating: {
            Scopes: [{PartID: partA, Name: "Перша частина", Weight: 1}, {PartID: partB, Name: "Друга частина", Weight: 1}],
            Entries: [3, 1, 2].map((n, index) => ({Place: index + 1, TeamID: teamID(n), TeamName: `Команда ${n}`, NameHidden: false, Rating: 90 - index * 20, Points: 500 - index * 100,
                Parts: [{PartID: partA, Points: 100 * (3 - index), Rating: 100 - index * 10, Place: index + 1}, {PartID: partB, Points: 50 * (index + 1), Rating: 40 + index * 30, Place: 3 - index}]})),
        },
    });
    const layout = () => only({type: "table", w: 12, h: 4, props: {rating: true}});
    const names = (container: HTMLElement) => [...container.querySelectorAll("td.live-table__name")].map(cell => cell.textContent);

    it("shows the rating with one decimal and the points beside it, in the order of the rating", async () => {
        stubBoxes(1600, 500);
        const {container} = await mount(layout(), false, {results: withRating()});
        expect(names(container)).toEqual(["Команда 3", "Команда 1", "Команда 2"]);
        const cell = container.querySelector("tbody tr td.live-table__points")!;
        expect(cell.querySelector("b")?.textContent).toBe("90,0");
        expect(cell.querySelector("small")?.textContent).toBe("500");
        expect(container.querySelector("th.live-table__points")?.textContent).toBe("Рейтинг");
    });

    it("is the table of points without the switch, and says so when no part counts yet", async () => {
        stubBoxes(1600, 500);
        expect(names((await mount(only({type: "table", w: 12, h: 4}), false, {results: withRating()})).container)).toEqual(["Команда 1", "Команда 2", "Команда 3"]);
        cleanup();
        const none = {...withRating(), Rating: undefined};
        const {container} = await mount(layout(), false, {results: none});
        expect(container.querySelector("tbody tr")).toBeNull();
        expect(container.textContent).toContain("Рейтинг зʼявиться");
    });

    it("lets a page reader pick the part, and opens the parts of a team", async () => {
        stubBoxes(1600, 700);
        vi.useFakeTimers({now});
        const view = render(<LiveCanvas layout={layout()} event={event} results={withRating()} reader={{ownTeamID: null}} />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        const select = view.container.querySelector("select.live-list__scope") as HTMLSelectElement;
        expect([...select.options].map(option => option.textContent)).toEqual(["Увесь захід", "Перша частина", "Друга частина"]);
        await act(async () => {fireEvent.change(select, {target: {value: partB}});});
        // In the second part the places run 1.. by the place in it.
        expect(names(view.container)).toEqual(["Команда 2", "Команда 1", "Команда 3"]);
        await act(async () => {fireEvent.change(select, {target: {value: "event"}});});
        await act(async () => {fireEvent.click(view.container.querySelector("button.live-table__pick")!);});
        const parts = view.container.querySelector(".live-rating-parts")!;
        expect(parts.textContent).toContain("Команда 3");
        expect(parts.textContent).toContain("Перша частина");
        expect(parts.textContent).toContain("Друга частина");
        // A second press closes it.
        await act(async () => {fireEvent.click(view.container.querySelector("button.live-table__pick")!);});
        expect(view.container.querySelector(".live-rating-parts")).toBeNull();
        await act(async () => {fireEvent.click(view.container.querySelector("button.live-table__pick")!);});
        await act(async () => {fireEvent.keyDown(document, {key: "Escape"});});
        expect(view.container.querySelector(".live-rating-parts")).toBeNull();
    });

    it("on a phone opens the standing of a team right under its row and pushes the rows below down", async () => {
        stubBoxes(360, 900);
        vi.useFakeTimers({now});
        const view = render(<LiveCanvas layout={layout()} event={event} results={withRating()} stack reader={{ownTeamID: null}} />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        const buttons = [...view.container.querySelectorAll("button.live-table__pick")];
        await act(async () => {fireEvent.click(buttons[1]);});
        const rows = [...view.container.querySelectorAll("tbody tr")];
        const at = rows.findIndex(row => row.classList.contains("live-rating-parts-row"));
        expect(rows[at - 1].getAttribute("data-row")).toBe(teamID(1));
        expect(rows[at].textContent).toContain("Команда 1");
        expect(rows[at + 1].getAttribute("data-row")).toBe(teamID(2));
        await act(async () => {fireEvent.keyDown(document, {key: "Escape"});});
        expect(view.container.querySelector(".live-rating-parts-row")).toBeNull();
    });

    it("gives a hall screen no picker, and the editor a sample", async () => {
        stubBoxes(1600, 500);
        expect((await mount(layout(), false, {results: withRating()})).container.querySelector("select.live-list__scope")).toBeNull();
        cleanup();
        vi.useFakeTimers({now});
        const editor = render(<LiveCanvas layout={layout()} event={event} results={board(3)} edit />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        expect(editor.container.querySelector("tbody tr td.live-table__points b")?.textContent).toMatch(/^\d+,\d$/);
    });
});

describe("big task progress columns", () => {
    const withTasks = (): ManageResultsSnapshot => {
        const results = board(3);
        results.Scoreboard = results.Scoreboard.map((team, index) => ({...team, TaskDone: [2 - index, index]}));
        results.BigTasks = [{ID: teamID(91), Name: "Перший ланцюг", Total: 2, FirstTeamID: teamID(1)}, {ID: teamID(92), Name: "Другий ланцюг", Total: 3, FirstTeamID: null}];
        return results;
    };

    it("draws a column per big task with solved over total and marks the first finisher", async () => {
        stubBoxes(1600, 500);
        const {container} = await mount(only({type: "table", w: 12, h: 4, props: {showTasks: true}}), false, {results: withTasks()});
        expect([...container.querySelectorAll("th.live-table__task")].map(cell => cell.textContent)).toEqual(["Перший ланцюг", "Другий ланцюг"]);
        const row = container.querySelector("tr[data-row='" + teamID(1) + "']")!;
        expect([...row.querySelectorAll("td.live-table__progress b")].map(cell => cell.textContent)).toEqual(["2/2", "0/3"]);
        expect(row.querySelectorAll("svg[aria-label]")).toHaveLength(1);
        expect(container.querySelectorAll("svg[aria-label='Перша завершила модуль']")).toHaveLength(1);
    });

    it("shows no columns without the switch or without the data", async () => {
        stubBoxes(1600, 500);
        expect((await mount(only({type: "table", w: 12, h: 4, props: {}}), false, {results: withTasks()})).container.querySelector("th.live-table__task")).toBeNull();
        cleanup();
        const bare = board(3);
        expect((await mount(only({type: "table", w: 12, h: 4, props: {showTasks: true}}), false, {results: bare})).container.querySelector("th.live-table__task")).toBeNull();
    });

    it("draws sample columns in the editor, and none on a screen that has no tasks to tell", async () => {
        stubBoxes(1600, 500);
        vi.useFakeTimers({now});
        const layout = only({type: "table", w: 12, h: 4, props: {showTasks: true}});
        const editor = render(<LiveCanvas layout={layout} event={event} results={board(3)} edit />);
        await act(async () => {vi.advanceTimersByTime(1000);});
        expect(editor.container.querySelectorAll("th.live-table__task")).toHaveLength(3);
        cleanup();
        expect((await mount(layout, false, {results: board(3)})).container.querySelector("th.live-table__task")).toBeNull();
    });

    it("with the rating on, the task columns stay only while they fit beside it", async () => {
        const results = {...withTasks(), Rating: {Scopes: [{PartID: teamID(95), Name: "Частина", Weight: 1}], Entries: [1, 2, 3].map(n => ({Place: n, TeamID: teamID(n), TeamName: `Команда ${n}`, NameHidden: false, Rating: 100 - n, Points: 100, Parts: []}))}};
        const layout = only({type: "table", w: 12, h: 4, props: {showTasks: true, rating: true}});
        stubBoxes(1800, 500);
        expect((await mount(layout, false, {results})).container.querySelector("th.live-table__points")?.textContent).toBe("Рейтинг");
        cleanup();
        stubBoxes(1800, 500);
        const wide = (await mount(layout, false, {results})).container.querySelectorAll("th.live-table__task").length;
        cleanup();
        stubBoxes(360, 500);
        const narrow = (await mount(layout, false, {results})).container.querySelectorAll("th.live-table__task").length;
        expect(wide).toBe(2);
        expect(narrow).toBeLessThan(wide);
    });

    it("keeps only the columns that fit the width", () => {
        expect(liveTaskColumns(1000, 20, 5)).toBe(4);
        expect(liveTaskColumns(300, 20, 5)).toBe(1);
        expect(liveTaskColumns(100, 20, 5)).toBe(0);
        expect(liveTaskColumns(1000, 20, 2)).toBe(2);
    });
});
