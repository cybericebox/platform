// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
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
    render(<ManagerSidebar event={{...event, Participation: participation}} pathname="/manage/people" pages={[]} pagesError={false} canManage platformStaff={options.platformStaff ?? false} reportCount={options.reportCount} analytics={options.reportCount === undefined ? undefined : {Sections: false, Sensitive: true} as never} infrastructureAllowed={infrastructure} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
    // The group of the current page (/manage/people) opens on its own.
    expect(screen.getByRole("button", {name: "Участь"}).getAttribute("aria-expanded")).toBe("true");
}

describe("participation navigation", () => {
    it("places participation and challenges immediately after event settings", () => {
        renderSidebar(0);
        const headings = screen.getAllByRole("button", {name: /^(Захід|Участь|Модулі завдань|Сторінки)$/});
        expect(headings.map(heading => heading.textContent?.trim())).toEqual(["Захід", "Участь", "Модулі завдань", "Сторінки"]);
    });

    it("has one page of people for participants and teams, in an individual event too", () => {
        renderSidebar(0);
        expect(screen.getByRole("link", {name: "Форми"}).getAttribute("href")).toBe("/manage/surveys");
        expect(screen.getByRole("link", {name: "Реєстрація"})).toBeTruthy();
        expect(screen.getByRole("link", {name: "Люди й команди"})).toBeTruthy();
        expect(screen.queryByRole("link", {name: "Учасники"})).toBeNull();
        expect(screen.queryByRole("link", {name: "Додаткові поля"})).toBeNull();
        expect(screen.queryByRole("link", {name: "Заявки"})).toBeNull();
        expect(screen.queryByRole("link", {name: "Команди"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Форми"})).toBeNull();
    });

    it("shows stands only when infrastructure tasks are allowed", () => {
        renderSidebar(1);
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        expect(screen.queryByRole("link", {name: "Стенди"})).toBeNull();
        cleanup();
        renderSidebar(1, true);
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        expect(screen.getByRole("link", {name: "Стенди"})).toBeTruthy();
    });

    it("shows private registries in the tasks group only when infrastructure tasks are allowed", () => {
        renderSidebar(1);
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        expect(screen.queryByRole("link", {name: "Приватні реєстри"})).toBeNull();
        cleanup();
        renderSidebar(1, true);
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        const link = screen.getByRole("link", {name: "Приватні реєстри"});
        expect(link.getAttribute("href")).toBe("/manage/private-registries");
        expect(document.getElementById("event-manage-group-challenges")!.contains(link)).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Захід"}));
        expect(document.getElementById("event-manage-group-event")!.querySelector('a[href="/manage/private-registries"]')).toBeNull();
    });

    it("orders the challenges group: tasks, groups, settings, stands, resources, journal", () => {
        renderSidebar(1, true);
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        const links = Array.from(document.getElementById("event-manage-group-challenges")!.querySelectorAll("a"));
        expect(links.map(link => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
            ["Перелік модулів", "/manage/exercises"],
            ["Вигляд і порядок", "/manage/exercise-groups"],
            ["Оцінювання й підказки", "/manage/challenge-settings"],
            ["Приватні реєстри", "/manage/private-registries"],
            ["Стенди", "/manage/labs"],
            ["Ресурси", "/manage/resources"],
            ["Журнал спроб", "/manage/submissions"],
        ]);
    });
    it("lists the settings page and the sending journal under notifications", () => {
        renderSidebar(0);
        fireEvent.click(screen.getByRole("button", {name: "Сповіщення"}));
        expect(screen.getByRole("link", {name: "Відправник листів"}).getAttribute("href")).toBe("/manage/mail");
        expect(screen.getByRole("link", {name: "Журнал надсилання"}).getAttribute("href")).toBe("/manage/mail-journal");
    });

    describe("analytics group", () => {
        function renderAnalytics(analytics: {Sections: boolean; Sensitive: boolean; People: boolean} | undefined, infrastructure = false) {
            render(<ManagerSidebar event={{...event, Participation: 1}} pathname="/manage/analytics" pages={[]} pagesError={false} canManage infrastructureAllowed={infrastructure} analytics={analytics} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
            const heading = screen.queryByRole("button", {name: "Аналітика"});
            if (heading) fireEvent.click(heading);
        }
        const items = () => Array.from(document.getElementById("event-manage-group-analytics")!.querySelectorAll("a")).map(link => [link.textContent?.trim(), link.getAttribute("href")]);

        it("is hidden until the viewer is known to have analytics access", () => {
            renderAnalytics(undefined);
            expect(screen.queryByRole("button", {name: "Аналітика"})).toBeNull();
            cleanup();
            renderAnalytics({Sections: false, Sensitive: false, People: false});
            expect(screen.queryByRole("button", {name: "Аналітика"})).toBeNull();
        });

        it("lists the four pages in order", () => {
            renderAnalytics({Sections: true, Sensitive: false, People: false});
            expect(items()).toEqual([
                ["Хід заходу", "/manage/analytics"],
                ["Завдання", "/manage/analytics/tasks"],
                ["Команди", "/manage/analytics/teams"],
                ["Підсумки", "/manage/analytics/summary"],
            ]);
        });

        it("keeps integrity beside fair play, for the sensitive level of an analytics viewer only", () => {
            const challenges = () => {
                fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
                return Array.from(document.getElementById("event-manage-group-challenges")!.querySelectorAll("a")).map(link => link.getAttribute("href"));
            };
            renderAnalytics({Sections: true, Sensitive: true, People: true});
            expect(challenges().slice(-2)).toEqual(["/manage/fairplay", "/manage/analytics/integrity"]);
            cleanup();
            renderAnalytics({Sections: true, Sensitive: false, People: true});
            expect(challenges()).not.toContain("/manage/analytics/integrity");
            cleanup();
            renderAnalytics({Sections: false, Sensitive: true, People: false});
            expect(challenges().slice(-1)).toEqual(["/manage/fairplay"]);
        });
    });

    it("orders the notifications group in three blocks split by dividers", () => {
        renderSidebar(0);
        fireEvent.click(screen.getByRole("button", {name: "Сповіщення"}));
        const group = document.getElementById("event-manage-group-notifications")!;
        const order = Array.from(group.children).map(node => node.tagName === "HR" ? "|" : node.textContent?.trim());
        expect(order).toEqual(["Розсилка", "Банери", "|", "Шаблони на сайті", "Шаблони листів", "Відправник листів", "|", "Журнал надсилання"]);
        expect(group.querySelector('a[href="/manage/mail"]')).toBeTruthy();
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
            render(<ManagerSidebar event={event} pathname={pathname} pages={[]} pagesError={false} canManage infrastructureAllowed={false} analytics={{Sections: true, Sensitive: false, People: false}} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
            return Array.from(document.querySelectorAll("a[aria-current=page]")).map(link => link.getAttribute("href"));
        };
        it("marks only the best matching item on a sub-page", () => {
            expect(current("/manage/analytics/teams")).toEqual(["/manage/analytics/teams"]);
        });
        it("marks the first analytics page only on its own address", () => {
            expect(current("/manage/analytics")).toEqual(["/manage/analytics"]);
        });
        it("marks the overview only on /manage", () => {
            expect(current("/manage/schedule")).toEqual(["/manage/schedule"]);
        });
        it("does not repeat a group name as a region", () => {
            current("/manage/schedule");
            expect(screen.queryByRole("region")).toBeNull();
        });
    });

    describe("return to administration", () => {
        const back = () => screen.queryByRole("link", {name: "Повернутися до панелі платформи"});
        it("is hidden without an origin", () => {
            renderSidebar(0);
            expect(back()).toBeNull();
        });
        it("shows the validated admin origin and keeps it for the session", () => {
            window.history.replaceState(null, "", `/manage?from=${encodeURIComponent("https://admin.example.org/events")}`);
            renderSidebar(0);
            expect(back()!.getAttribute("href")).toBe("https://admin.example.org/events");
            cleanup();
            window.history.replaceState(null, "", "/manage/labs");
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
    it("counts them beside «Чесна гра», and shows no number when nobody waits", () => {
        renderSidebar(1, false, {reportCount: 3});
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        expect(screen.getByRole("link", {name: /^Чесна гра/}).textContent).toContain("3 без відповіді");
        cleanup();
        renderSidebar(1, false, {reportCount: 0});
        fireEvent.click(screen.getByRole("button", {name: "Модулі завдань"}));
        expect(screen.getByRole("link", {name: "Чесна гра"})).toBeTruthy();
    });
});

describe("the menu by keys", () => {
    const names = () => screen.getAllByRole("link").filter(link => (link.getAttribute("href") ?? "").startsWith("/manage")).map(link => link.textContent?.trim()).filter(Boolean).sort();
    const render2 = (keys?: string[], pathname = "/manage/people") => {
        render(<ManagerSidebar event={event} pathname={pathname} pages={[]} pagesError={false} canManage={!!keys && keys.length > 3 || keys === undefined} keys={keys} infrastructureAllowed analytics={{Sections: true, Sensitive: true, People: true}} onRetryPages={() => undefined} onNavigate={() => undefined} />);
        return names();
    };
    const owner = ["event.read", "event.settings.read", "event.settings.update", "event.staff.read", "event.staff.update", "event.stats.sensitive.read"];
    const moderator = ["event.read", "event.settings.read", "event.settings.update", "event.staff.read", "event.stats.sensitive.read"];
    const observer = ["event.read", "event.settings.read", "event.staff.read"];
    it("is the same for the owner, the moderator and the observer as without keys, with the staff page by its key", () => {
        const without = render2(undefined);
        cleanup();
        for (const keys of [owner, moderator, observer]) {
            expect(render2(keys)).toEqual(without);
            cleanup();
        }
        expect(render2(["event.read", "event.settings.read", "event.settings.update"])).toEqual(without.filter(name => name !== "Персонал"));
    });
    it("is the page of fair play alone for a juror who is no organiser", () => {
        expect(render2(["event.read", "event.stats.sensitive.read", "event.verdicts.decide"], "/manage/fairplay")).toEqual(["Чесна гра"]);
    });
    it("shows the page of fair play to a juror whose analytics are not loaded", () => {
        render(<ManagerSidebar event={event} pathname="/manage" pages={[]} pagesError={false} canManage={false} keys={["event.read", "event.stats.sensitive.read", "event.verdicts.decide"]} infrastructureAllowed={false} onRetryPages={() => undefined} onNavigate={() => undefined} />);
        expect(names()).toEqual(["Чесна гра"]);
    });
    it("keeps the whole menu for a juror who is also an organiser", () => {
        expect(render2([...owner, "event.verdicts.decide"], "/manage/fairplay").length).toBeGreaterThan(5);
    });
});

describe("the folded menu", () => {
    const menu = (desktop: boolean) => render(<ManagerSidebar event={event} pathname="/manage/people" pages={[]} pagesError={false} canManage desktop={desktop} account={<span data-testid="account" />} infrastructureAllowed={false} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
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
        show("/manage/appearance");
        expect(open()).toEqual(["Сторінки"]);
        fireEvent.click(screen.getByRole("button", {name: "Захід"}));
        expect(open()).toEqual(["Захід"]);
    });

    it("has «Now» above the groups and no way to the event site at its foot", () => {
        show("/manage/now");
        expect(open()).toEqual([]);
        expect(screen.getByRole("link", {name: "Зараз"}).getAttribute("aria-current")).toBe("page");
        const toSite = document.querySelectorAll('.ib-admin-side a[href="/"]');
        expect(toSite.length).toBe(1);
        expect(toSite[0].closest(".ib-admin-side__head")).not.toBeNull();
    });
});
