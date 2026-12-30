// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
vi.mock("@/utils/origins", async original => ({...(await original() as object), adminOrigin: "https://admin.example.org"}));
import {ManagerSidebar} from "./ManagerSidebar";

// Storage of the functional category is allowed here: these tests are about what is kept.
vi.mock("@/utils/consent", async importOriginal => ({...await importOriginal<typeof import("@/utils/consent")>(), functionalAllowed: () => true}))

afterEach(() => {cleanup(); window.localStorage.clear(); window.sessionStorage.clear(); window.history.replaceState(null, "", "/");});

const event = {
    EventID: "01900000-0000-7000-8000-000000000001", Tag: "test", Name: "Test",
    StartTime: "2026-09-28T00:00:00Z", FinishTime: null, Status: 2,
    Participation: 0, Registration: 1, CanViewResults: false, CanViewParticipants: false,
    PreviewDescription: "", PreviewPicture: "", LogoURL: "", FaviconURL: "",
    ShowStartCountdown: true, ShowFinishCountdown: true, FinishCountdownMinutes: 10,
    Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1},
} satisfies PublicEventInfo;

function renderSidebar(participation: 0 | 1, infrastructure = false, extra: {reportCount?: number; platformStaff?: boolean} | boolean = false) {
    const options = typeof extra === "boolean" ? {platformStaff: extra} : extra;
    render(<ManagerSidebar event={{...event, Participation: participation}} pathname="/manage/participants" pages={[]} pagesError={false} canManage platformStaff={options.platformStaff ?? false} reportCount={options.reportCount} analytics={options.reportCount === undefined ? undefined : {Sections: false, Sensitive: true} as never} infrastructureAllowed={infrastructure} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
    // The group of the current page (/manage/people) opens on its own.
    expect(screen.getByRole("button", {name: "Участь"}).getAttribute("aria-expanded")).toBe("true");
}

// jsdom is 1024 wide, a tablet, where the menu starts as icons: these cases are of a wide screen.
beforeEach(() => {vi.stubGlobal("matchMedia", (query: string) => ({matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {}}));});
describe("participation navigation", () => {
    it("places participation and challenges immediately after event settings", () => {
        renderSidebar(0);
        const headings = screen.getAllByRole("button", {name: /^(Захід|Участь|Завдання|Контроль|Результати|Сторінки|Сповіщення)$/});
        expect(headings.map(heading => heading.textContent?.trim())).toEqual(["Захід", "Участь", "Завдання", "Контроль", "Результати", "Сторінки", "Сповіщення"]);
    });

    it("has the teams beside the participants only in a team event", () => {
        renderSidebar(0);
        expect(screen.getByRole("link", {name: "Форми"}).getAttribute("href")).toBe("/manage/forms");
        expect(screen.getByRole("link", {name: "Реєстрація"})).toBeTruthy();
        expect(screen.getByRole("link", {name: "Учасники"})).toBeTruthy();
        expect(screen.queryByRole("link", {name: "Команди й учасники"})).toBeNull();
        cleanup();
        renderSidebar(1);
        expect(screen.getByRole("link", {name: "Команди й учасники"}).getAttribute("href")).toBe("/manage/teams");
        expect(screen.queryByRole("link", {name: "Учасники"})).toBeNull();
    });

    const rows = (group: string) => Array.from(document.getElementById(`event-manage-group-${group}`)!.querySelectorAll("a")).map(link => [link.textContent?.trim(), link.getAttribute("href")]);

    it("shows stands only when infrastructure tasks are allowed", () => {
        renderSidebar(1);
        expect(rows("control").map(row => row[0])).toEqual(["Спроби", "Відкриті підказки"]);
        cleanup();
        renderSidebar(1, true);
        expect(rows("control")).toContainEqual(["Стенди", "/manage/stands"]);
    });

    it("has one item for each page of the tasks", () => {
        renderSidebar(1, true);
        expect(rows("challenges")).toEqual([["Оцінювання", "/manage/modules/scoring"], ["Модулі", "/manage/modules"], ["Порядок і вигляд", "/manage/modules/order"], ["Демонстраційні модулі", "/manage/modules/demo"]]);
    });

    it("has the two items of templates and sending under notifications, parted by one line", () => {
        renderSidebar(0);
        const group = document.getElementById("event-manage-group-notifications")!;
        expect(Array.from(group.children).map(node => node.tagName === "HR" ? "|" : node.textContent?.trim())).toEqual(["Розсилки", "Банери", "|", "Шаблони", "Журнал сповіщень", "Налаштування"]);
        expect(rows("notifications").map(row => row[1])).toEqual(["/manage/notifications/broadcasts", "/manage/notifications/banners", "/manage/notifications/templates/email", "/manage/notifications/journal", "/manage/notifications/settings"]);
    });

    describe("analytics", () => {
        const analyticsRow = (analytics: {Sections: boolean; Sensitive: boolean; Answers: boolean; People: boolean} | undefined) => {
            render(<ManagerSidebar event={{...event, Participation: 1}} pathname="/manage/results/analytics/teams" pages={[]} pagesError={false} canManage infrastructureAllowed={false} analytics={analytics} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
            return screen.queryAllByRole("link", {name: "Завдання", hidden: true}).find(link => link.getAttribute("href")?.startsWith("/manage/results/")) ?? null;
        };

        it("is a group of its own, hidden until the viewer is known to have analytics access", () => {
            expect(analyticsRow(undefined)).toBeNull();
            cleanup();
            expect(analyticsRow({Sections: false, Sensitive: false, Answers: false, People: false})).toBeNull();
            cleanup();
            const link = analyticsRow({Sections: true, Sensitive: false, Answers: false, People: false})!;
            expect(link.getAttribute("href")).toBe("/manage/results/analytics/tasks");
            expect(screen.getAllByRole("link", {name: "Команди", hidden: true}).find(item => item.getAttribute("href") === "/manage/results/analytics/teams")!.getAttribute("aria-current")).toBe("page");
        });

        it("keeps fair play for the sensitive level only", () => {
            analyticsRow({Sections: true, Sensitive: false, Answers: false, People: true});
            expect(screen.queryByRole("link", {name: "Порушення", hidden: true})).toBeNull();
            cleanup();
            analyticsRow({Sections: false, Sensitive: true, Answers: true, People: false});
            expect(screen.getByRole("link", {name: "Порушення", hidden: true}).getAttribute("href")).toBe("/manage/fairplay");
        });
    });

    it("gives every top-level row and every sub-item an icon, in one row style", () => {
        renderSidebar(1, true);
        const nav = screen.getByRole("navigation", {name: "Розділи панелі заходу"});
        const rows = Array.from(nav.querySelectorAll<HTMLElement>(":scope > a, :scope > section > button"));
        expect(rows.length).toBeGreaterThan(5);
        for (const row of rows) {
            expect(row.classList.contains("ib-admin-side__item")).toBe(true);
            expect(row.querySelector("svg")).toBeTruthy();
        }
        for (const heading of Array.from(nav.querySelectorAll("button[aria-expanded=false]"))) fireEvent.click(heading);
        for (const link of Array.from(nav.querySelectorAll("section a.ib-admin-side__item"))) expect(link.querySelector("svg"), link.textContent ?? "").toBeTruthy();
    });

    it("does not indent sub-items", () => {
        renderSidebar(0);
        const items = document.getElementById("event-manage-group-participation")!;
        expect(items.className).toBe("ib-admin-side__items");
        expect(items.querySelector("a")!.className).toBe("ib-admin-side__item");
    });

    describe("current item", () => {
        const current = (pathname: string) => {
            render(<ManagerSidebar event={event} pathname={pathname} pages={[]} pagesError={false} canManage infrastructureAllowed={false} analytics={{Sections: true, Sensitive: false, Answers: false, People: false}} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
            return Array.from(document.querySelectorAll("a[aria-current=page]")).map(link => link.getAttribute("href"));
        };
        it("marks the item of the page and no other", () => {
            expect(current("/manage/results/analytics/teams")).toEqual(["/manage/results/analytics/teams"]);
        });
        it("marks the analytics item on its first page", () => {
            expect(current("/manage/results/analytics/tasks")).toEqual(["/manage/results/analytics/tasks"]);
        });
        it("marks «Розклад» as its own item", () => {
            expect(current("/manage/schedule")).toEqual(["/manage/schedule"]);
        });
        it("does not repeat a group name as a region", () => {
            current("/manage/schedule");
            expect(screen.queryByRole("region")).toBeNull();
        });
    });

    describe("return to administration", () => {
        const back = () => screen.queryByRole("link", {name: "До панелі платформи"});
        it("is hidden without an origin", () => {
            renderSidebar(0);
            expect(back()).toBeNull();
        });
        it("shows the validated admin origin and keeps it for the session", () => {
            window.history.replaceState(null, "", `/manage?from=${encodeURIComponent("https://admin.example.org/events")}`);
            renderSidebar(0);
            expect(back()!.getAttribute("href")).toBe("https://admin.example.org/events");
            cleanup();
            window.history.replaceState(null, "", "/manage/stands");
            renderSidebar(0);
            expect(back()!.getAttribute("href")).toBe("https://admin.example.org/events");
        });
        it("always shows the platform panel link to platform staff", () => {
            renderSidebar(0, false, true);
            expect(back()!.getAttribute("href")).toBe("https://admin.example.org");
        });
        it("ignores a foreign origin", () => {
            window.history.replaceState(null, "", `/manage?from=${encodeURIComponent("https://evil.example.com/events")}`);
            renderSidebar(0);
            expect(back()).toBeNull();
        });
    });
});

describe("reports without an answer", () => {
    it("counts them beside «Звернення», and shows no number when nobody waits", () => {
        renderSidebar(1, false, {reportCount: 3});
        fireEvent.click(screen.getByRole("button", {name: "Контроль"}));
        expect(screen.getByRole("link", {name: /^Звернення/}).textContent).toContain("3 без відповіді");
        cleanup();
        renderSidebar(1, false, {reportCount: 0});
        fireEvent.click(screen.getByRole("button", {name: "Контроль"}));
        expect(screen.getByRole("link", {name: "Звернення"})).toBeTruthy();
    });
});

describe("the menu by keys", () => {
    const names = () => screen.getAllByRole("link").filter(link => (link.getAttribute("href") ?? "").startsWith("/manage")).map(link => link.textContent?.trim()).filter(Boolean).sort();
    const render2 = (keys?: string[], pathname = "/manage/participants") => {
        render(<ManagerSidebar event={event} pathname={pathname} pages={[]} pagesError={false} canManage={!!keys && keys.length > 3 || keys === undefined} keys={keys} infrastructureAllowed analytics={{Sections: true, Sensitive: true, Answers: true, People: true}} onRetryPages={() => undefined} onNavigate={() => undefined} />);
        return names();
    };
    const lists = ["event.teams.read", "event.participants.list", "event.forms.read"];
    const owner = [...lists, "event.read", "event.settings.read", "event.settings.update", "event.staff.read", "event.staff.update", "event.stats.sensitive.read"];
    const moderator = [...lists, "event.read", "event.settings.read", "event.settings.update", "event.staff.read", "event.stats.sensitive.read"];
    const observer = [...lists, "event.read", "event.settings.read", "event.staff.read"];
    it("is the same for the owner, the moderator and the observer as without keys, with the staff page by its key", () => {
        const without = render2(undefined);
        cleanup();
        for (const keys of [owner, moderator, observer]) {
            expect(render2(keys)).toEqual(without);
            cleanup();
        }
        expect(render2([...lists, "event.read", "event.settings.read", "event.settings.update"])).toEqual(without.filter(name => name !== "Персонал"));
    });
    it("is the page of fair play alone for a juror who is no organiser", () => {
        expect(render2(["event.read", "event.stats.sensitive.read", "event.verdicts.decide"], "/manage/fairplay")).toEqual(["Звернення", "Порушення"]);
    });
    it("shows the page of fair play to a juror whose analytics are not loaded", () => {
        render(<ManagerSidebar event={event} pathname="/manage" pages={[]} pagesError={false} canManage={false} keys={["event.read", "event.stats.sensitive.read", "event.verdicts.decide"]} infrastructureAllowed={false} onRetryPages={() => undefined} onNavigate={() => undefined} />);
        expect(names()).toEqual(["Звернення", "Порушення"]);
    });
    it("keeps the whole menu for a juror who is also an organiser", () => {
        expect(render2([...owner, "event.verdicts.decide"], "/manage/fairplay").length).toBeGreaterThan(3);
    });
});

describe("the folded menu", () => {
    const menu = (desktop: boolean) => render(<ManagerSidebar event={event} pathname="/manage/participants" pages={[]} pagesError={false} canManage desktop={desktop} account={<span data-testid="account" />} infrastructureAllowed={false} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
    const heading = () => screen.getByRole("button", {name: "Участь"});

    it("folds to icons by hand, keeps the choice, and a group unfolds it again", () => {
        menu(true);
        fireEvent.click(screen.getByRole("button", {name: "Згорнути меню"}));
        expect(document.querySelector(".ib-admin-side")!.hasAttribute("data-folded")).toBe(true);
        expect(heading().getAttribute("aria-expanded")).toBe("false");
        expect(heading().hasAttribute("data-current")).toBe(true);
        cleanup();
        menu(true);
        fireEvent.click(heading());
        expect(document.querySelector(".ib-admin-side")!.hasAttribute("data-folded")).toBe(false);
        expect(heading().getAttribute("aria-expanded")).toBe("true");
    });

    it("has neither the fold button nor the account on a phone", () => {
        menu(false);
        expect(screen.queryByRole("button", {name: "Згорнути меню"})).toBeNull();
        expect(screen.queryByTestId("account")).toBeNull();
    });
});

describe("the groups of the menu", () => {
    const show = (pathname: string) => render(<ManagerSidebar event={event} pathname={pathname} pages={[]} pagesError={false} canManage infrastructureAllowed={false} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
    const open = () => Array.from(document.querySelectorAll(".ib-admin-side__heading[aria-expanded=true]"), button => button.textContent?.trim());

    it("opens the group of the page after a load, never two at once", () => {
        show("/manage/settings");
        expect(open()).toEqual(["Захід"]);
        fireEvent.click(screen.getByRole("button", {name: "Сторінки"}));
        expect(open()).toEqual(["Сторінки"]);
    });

    it("parts «Now» from the first group by that group's own line only", () => {
        show("/manage");
        const nav = document.querySelector(".ib-admin-side__nav")!;
        expect(nav.querySelector(":scope > hr")).toBeNull();
        expect(nav.querySelector(":scope > a + section.ib-admin-side__section")).not.toBeNull();
    });

    it("has «Now» above the groups and no way to the event site at its foot", () => {
        show("/manage");
        expect(open()).toEqual([]);
        expect(screen.getByRole("link", {name: "Головна"}).getAttribute("aria-current")).toBe("page");
        const toSite = document.querySelectorAll('.ib-admin-side a[href="/"]');
        expect(toSite.length).toBe(1);
        expect(toSite[0].closest(".ib-admin-side__head")).not.toBeNull();
    });
});

describe("preparation and the head of the menu", () => {
    const menu = (shown: boolean, desktop = true) => render(<ManagerSidebar event={event} pathname="/manage" pages={[]} pagesError={false} canManage desktop={desktop} infrastructureAllowed={false}
        preparation={{shown, badge: shown && <span>3/10</span>}} status={<span>Опубліковано</span>} preview={<button type="button">preview</button>} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);

    it("has the preparation above «Now» with what is left of it, until the start", () => {
        menu(true);
        expect(screen.getByRole("link", {name: /^Підготовка/}).textContent).toBe("Підготовка3/10");
        cleanup();
        menu(false);
        expect(screen.queryByRole("link", {name: /^Підготовка/})).toBeNull();
    });

    it("tells the state of the event in the head and offers the participant's view as a line of the menu", () => {
        menu(false);
        const head = document.querySelector(".ib-admin-side__head")!;
        expect(head.textContent).toContain("Опубліковано");
        // The state stands under the name, beside the logo, in the row of the menu's button: nothing under the row.
        expect(head.querySelector(".ib-admin-side__row .ib-admin-side__title")!.textContent).toContain("Опубліковано");
        expect(head.querySelector(".ib-admin-side__under")).toBeNull();
        expect(head.contains(screen.getByRole("button", {name: "preview"}))).toBe(false);
        // Viewing as a participant is pinned: the first of the bottom group, not a section of the list.
        expect(document.querySelector(".ib-admin-side__foot")!.firstElementChild).toBe(screen.getByRole("button", {name: "preview"}));
    });
});
