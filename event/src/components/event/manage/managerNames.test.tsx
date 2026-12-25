// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import uk from "../../../../messages/uk.json";
import en from "../../../../messages/en.json";
import {ManagerSidebar} from "./ManagerSidebar";
import {managerCrumbs} from "./managerNavigation";

afterEach(cleanup);

// Every page of the menu: the file that draws its title and the key it draws it with.
const pages: Record<string, [string, string]> = {
    "/manage/now": ["now/NowPage.tsx", "manage.now.title"],
    "/manage/settings": ["../../../app/manage/settings/page.tsx", "manage.settings.title"],
    "/manage/appearance": ["../../../app/manage/appearance/page.tsx", "manage.appearance.title"],
    "/manage/participation-settings": ["../../../app/manage/participation-settings/page.tsx", "manage.participation.title"],
    "/manage/schedule": ["../../../app/manage/schedule/page.tsx", "manage.schedule.title"],
    "/manage/journal": ["journal/EventJournalPage.tsx", "manage.eventJournal.title"],
    "/manage/staff": ["staff/StaffPage.tsx", "manage.staff.title"],
    "/manage/registration": ["RegistrationSection.tsx", "manage.registration.title"],
    "/manage/people": ["people/PeopleManager.tsx", "manage.people.title"],
    "/manage/surveys": ["../../../app/manage/surveys/page.tsx", "manage.nav.surveys"],
    "/manage/exercises": ["exercises/ExercisesSection.tsx", "manage.nav.exercises"],
    "/manage/exercise-groups": ["exercises/BoardViewPage.tsx", "manage.nav.exerciseGroups"],
    "/manage/challenge-settings": ["exercises/ChallengeSettings.tsx", "manage.nav.challengeSettings"],
    "/manage/private-registries": ["RegistriesSection.tsx", "manage.registries.title"],
    "/manage/labs": ["../../../app/manage/labs/page.tsx", "manage.labs.title"],
    "/manage/resources": ["resources/ResourcesPage.tsx", "manage.resources.title"],
    "/manage/submissions": ["AttemptsManager.tsx", "manage.journal.title"],
    "/manage/fairplay": ["fairplay/FairPlayPage.tsx", "manage.fairplay.title"],
    "/manage/analytics": ["analytics/run/AnalyticsRun.tsx", "manage.analytics.run.title"],
    "/manage/analytics/tasks": ["analytics/tasks/AnalyticsTasks.tsx", "manage.analytics.section.tasks.title"],
    "/manage/analytics/teams": ["analytics/teams/AnalyticsTeams.tsx", "manage.analytics.teams.title"],
    "/manage/analytics/summary": ["analytics/AnalyticsSummary.tsx", "manage.analytics.summary.title"],
    "/manage/analytics/integrity": ["analytics/AnalyticsIntegrity.tsx", "manage.analytics.section.integrity.title"],
    "/manage/content/landing": ["../../../app/manage/content/landing/page.tsx", "manage.content.landing.title"],
    "/manage/results": ["../../../app/manage/results/page.tsx", "manage.results.title"],
    "/manage/results-settings": ["../../../app/manage/results-settings/page.tsx", "manage.nav.resultsSettings"],
    "/manage/live": ["../live/editor/LiveEditor.tsx", "manage.live.title"],
    "/manage/broadcasts": ["broadcasts/BroadcastHistory.tsx", "manage.broadcasts.title"],
    "/manage/banners": ["broadcasts/BannersManager.tsx", "manage.banners.title"],
    "/manage/notifications": ["../../../app/manage/notifications/page.tsx", "manage.nav.notificationsOnSite"],
    "/manage/email": ["../../../app/manage/email/page.tsx", "manage.nav.emailTemplates"],
    "/manage/mail": ["MailSection.tsx", "manage.nav.mail"],
    "/manage/mail-journal": ["MailJournal.tsx", "manage.mailJournal.title"],
};
const ukrainian = uk as Record<string, string>, english = en as Record<string, string>;

function menu(participation = 1): {href: string; label: string}[] {
    render(<ManagerSidebar event={{EventID: "e1", Name: "Cup", Participation: participation} as PublicEventInfo} pathname="/manage" pages={[]} pagesError={false} canManage infrastructureAllowed analytics={{Sections: true, Sensitive: true} as never} onRetryPages={vi.fn()} onNavigate={vi.fn()} />);
    // the items above the groups, then the items of every group
    const found: {href: string; label: string}[] = Array.from(document.querySelectorAll(".ib-admin-side__nav>a"), link => ({href: link.getAttribute("href")!, label: link.textContent!.trim()}));
    for (const heading of screen.getAllByRole("button").filter(button => button.hasAttribute("aria-controls"))) {
        if (heading.getAttribute("aria-expanded") === "false") fireEvent.click(heading);
        for (const link of document.getElementById(heading.getAttribute("aria-controls")!)!.querySelectorAll("a")) found.push({href: link.getAttribute("href")!, label: link.textContent!.trim()});
    }
    return found.filter(item => item.href !== "/manage/content/pages/new");
}

describe("the names of the panel", () => {
    it("are one text in the menu, the breadcrumb (and so the tab) and the title of the page", () => {
        const items = menu();
        expect(items.map(item => item.href).sort()).toEqual(Object.keys(pages).sort());
        for (const {href, label} of items) {
            const [file, key] = pages[href];
            expect(managerCrumbs(href, [])?.at(-1)?.label, href).toBe(label);
            expect(ukrainian[key], href).toBe(label);
            expect(readFileSync(resolve(__dirname, file), "utf8"), file).toMatch(new RegExp(`\\btm?\\("${key.replaceAll(".", "\\.")}"\\)`));
            expect(Object.keys(ukrainian).some(name => name.startsWith("manage.nav.") && ukrainian[name] === label && english[name] === english[key]), `${href} in English`).toBe(true);
        }
    });
    it("names the analytics page of an individual event after its people", () => {
        const label = menu(0).find(item => item.href === "/manage/analytics/teams")?.label;
        expect(label).toBe(ukrainian["manage.analytics.teams.titleSolo"]);
        expect(managerCrumbs("/manage/analytics/teams", [], false)?.at(-1)?.label).toBe(label);
    });
    it("repeat in no two items of the menu", () => {
        const labels = menu().map(item => item.label);
        expect(labels.filter((label, index) => labels.indexOf(label) !== index)).toEqual([]);
    });
});
