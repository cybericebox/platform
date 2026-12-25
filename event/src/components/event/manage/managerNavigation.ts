import type {ManagePage} from "@/api/manage";
import {signalLabel} from "@/api/manageNotifications";
import {t} from "@/i18n/t";

export type ManageCrumb = {label: string; href?: string};

// Section of the sidebar group each page lives in; a top-level page has none.
const sections: {group: () => string; pages: string[]}[] = [
    {group: () => t("manage.nav.group.event"), pages: ["/manage/settings", "/manage/schedule", "/manage/staff", "/manage/journal"]},
    {group: () => t("manage.nav.group.participation"), pages: ["/manage/participation-settings", "/manage/registration", "/manage/people", "/manage/surveys"]},
    {group: () => t("manage.nav.pages"), pages: ["/manage/appearance"]},
    {group: () => t("manage.nav.group.challenges"), pages: ["/manage/challenge-settings", "/manage/exercise-groups", "/manage/exercises", "/manage/private-registries", "/manage/labs", "/manage/resources", "/manage/submissions", "/manage/fairplay", "/manage/analytics/integrity"]},
    {group: () => t("manage.nav.group.analytics"), pages: ["/manage/analytics", "/manage/analytics/tasks", "/manage/analytics/teams", "/manage/analytics/summary"]},
    {group: () => t("manage.nav.group.results"), pages: ["/manage/results", "/manage/live", "/manage/results-settings"]},
    {group: () => t("manage.nav.group.notifications"), pages: ["/manage/banners", "/manage/notifications", "/manage/email", "/manage/mail", "/manage/mail-journal"]},
];

const pageNames: Record<string, () => string> = {
    "/manage/now": () => t("manage.nav.now"),
    "/manage/settings": () => t("manage.nav.settings"),
    "/manage/appearance": () => t("manage.nav.appearance"),
    "/manage/participation-settings": () => t("manage.nav.participationSettings"),
    "/manage/registration": () => t("manage.nav.registration"),
    "/manage/results-settings": () => t("manage.nav.resultsSettings"),
    "/manage/schedule": () => t("manage.nav.schedule"),
    "/manage/staff": () => t("manage.nav.staff"),
    "/manage/journal": () => t("manage.nav.eventJournal"),
    "/manage/private-registries": () => t("manage.nav.registries"),
    "/manage/exercise-groups": () => t("manage.nav.exerciseGroups"),
    "/manage/exercises": () => t("manage.nav.exercises"),
    "/manage/labs": () => t("manage.nav.labs"),
    "/manage/resources": () => t("manage.nav.resources"),
    "/manage/challenge-settings": () => t("manage.nav.challengeSettings"),
    "/manage/submissions": () => t("manage.nav.submissions"),
    "/manage/fairplay": () => t("manage.nav.fairplay"),
    "/manage/analytics": () => t("manage.nav.analytics.run"),
    "/manage/analytics/tasks": () => t("manage.nav.analytics.tasks"),
    "/manage/analytics/teams": () => t("manage.nav.analytics.teams"),
    "/manage/analytics/summary": () => t("manage.nav.analytics.summary"),
    "/manage/analytics/integrity": () => t("manage.nav.analytics.integrity"),
    "/manage/results": () => t("manage.nav.results"),
    "/manage/live": () => t("manage.nav.live"),
    "/manage/people": () => t("manage.nav.people"),
    "/manage/surveys": () => t("manage.nav.surveys"),
    "/manage/notifications": () => t("manage.nav.notificationsOnSite"),
    "/manage/email": () => t("manage.nav.emailTemplates"),
    "/manage/banners": () => t("manage.nav.banners"),
    "/manage/mail": () => t("manage.nav.mail"),
    "/manage/mail-journal": () => t("manage.nav.mailJournal"),
};

/**
 * The top bar trail of a /manage address: «Section › Page» (a nested page adds its parent page as a link).
 * A top-level page is a single crumb; an unknown address is null, so the bar never names a wrong section.
 */
export function managerCrumbs(pathname: string, pages: ManagePage[], teamMode = true): ManageCrumb[] | null {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    if (path === "/manage") return [{label: t("manage.nav.overview")}];
    if (path === "/manage/now") return [{label: t("manage.nav.now")}];
    // An individual event names that page after its people.
    const pageName = !teamMode && path === "/manage/analytics/teams" ? () => t("manage.nav.analytics.teamsSolo") : pageNames[path];
    const group = sections.find(item => item.pages.includes(path));
    if (pageName && group) return [{label: group.group()}, {label: pageName()}];
    // A template page is named after its signal and sits under its list; a custom template page is named after its kind.
    for (const [base, list] of [["/manage/notifications/", "/manage/notifications"], ["/manage/email/", "/manage/email"]]) {
        if (path === `${base}custom/new`) return [{label: t("manage.nav.group.notifications")}, {label: pageNames[list](), href: list}, {label: t("manage.customTemplates.newTitle")}];
        if (path.startsWith(`${base}custom/`)) return [{label: t("manage.nav.group.notifications")}, {label: pageNames[list](), href: list}, {label: t("manage.customTemplates.editTitle")}];
        if (path.startsWith(base) && path.length > base.length) {
            return [{label: t("manage.nav.group.notifications")}, {label: pageNames[list](), href: list}, {label: signalLabel(decodeURIComponent(path.slice(base.length))).title}];
        }
    }
    const notifications = t("manage.nav.group.notifications");
    if (path === "/manage/broadcasts/new") return [{label: notifications}, {label: t("manage.nav.broadcasts"), href: "/manage/broadcasts"}, {label: t("manage.broadcasts.new")}];
    if (path === "/manage/broadcasts" || path.startsWith("/manage/broadcasts/")) return [{label: notifications}, {label: t("manage.nav.broadcasts")}];
    const pagesGroup = t("manage.nav.pages");
    if (path === "/manage/content/landing") return [{label: pagesGroup}, {label: t("manage.nav.landing")}];
    if (path === "/manage/content/pages/new") return [{label: pagesGroup}, {label: t("manage.nav.newPage")}];
    // The editor address follows the draft slug while a draft exists.
    const page = pages.find(item => path === `/manage/content/pages/${item.Draft?.Slug ?? item.Slug}` || path === `/manage/content/pages/${item.Slug}`);
    if (page) return [{label: pagesGroup}, {label: page.Draft?.Title ?? page.Title}];
    return null;
}

// The open page's own name, for the tab title.
export function managerLocationTitle(pathname: string, pages: ManagePage[], teamMode = true): string | null {
    const crumbs = managerCrumbs(pathname, pages, teamMode);
    return crumbs ? crumbs[crumbs.length - 1].label : null;
}
