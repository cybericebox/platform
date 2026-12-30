import type {ManagePage} from "@/api/manage";
import {signalLabel} from "@/api/manageNotifications";
import {t} from "@/i18n/t";

export type ManageCrumb = {label: string; href?: string};

// Section of the sidebar group each page lives in; a top-level page has none.
const sections: {group: () => string; pages: string[]}[] = [
    {group: () => t("manage.nav.group.event"), pages: ["/manage/settings", "/manage/schedule", "/manage/staff", "/manage/journal"]},
    {group: () => t("manage.nav.group.participation"), pages: ["/manage/participation", "/manage/teams", "/manage/participants", "/manage/teams/fields", "/manage/participants/fields", "/manage/registration", "/manage/forms"]},
    {group: () => t("manage.nav.group.challenges"), pages: ["/manage/modules/scoring", "/manage/modules", "/manage/modules/order", "/manage/modules/demo"]},
    {group: () => t("manage.nav.group.control"), pages: ["/manage/attempts", "/manage/hints", "/manage/fairplay", "/manage/fairplay/reports", "/manage/stands", "/manage/resources"]},
    {group: () => t("manage.nav.group.results"), pages: ["/manage/results/visibility", "/manage/results/table", "/manage/results/screens"]},
    {group: () => t("manage.nav.group.analytics"), pages: ["/manage/results/analytics/tasks", "/manage/results/analytics/teams", "/manage/results/analytics/report"]},
    {group: () => t("ui.notif.menu"), pages: ["/manage/notifications/banners", "/manage/notifications/templates/site", "/manage/notifications/templates/email", "/manage/notifications/settings", "/manage/notifications/journal"]},
];

const pageNames: Record<string, () => string> = {
    "/manage": () => t("manage.nav.now"),
    "/manage/settings": () => t("manage.nav.tab.description"),
    "/manage/participation": () => t("manage.nav.participationSettings"),
    "/manage/registration": () => t("manage.nav.registration"),
    "/manage/results/visibility": () => t("manage.nav.tab.visibility"),
    "/manage/schedule": () => t("manage.nav.schedule"),
    "/manage/staff": () => t("manage.nav.staff"),
    "/manage/journal": () => t("manage.nav.eventJournal"),
    "/manage/modules/order": () => t("manage.nav.exerciseGroups"),
    "/manage/modules": () => t("manage.nav.modules"),
    "/manage/modules/demo": () => t("manage.nav.tab.testModules"),
    "/manage/teams": () => t("manage.nav.teams"),
    "/manage/fairplay/reports": () => t("manage.fairplay.tab.reports"),
    "/manage/stands": () => t("manage.nav.labs"),
    "/manage/resources": () => t("manage.nav.resources"),
    "/manage/modules/scoring": () => t("manage.nav.challengeSettings"),
    "/manage/attempts": () => t("manage.nav.submissions"),
    "/manage/fairplay": () => t("manage.violations.title"),
    "/manage/hints": () => t("manage.nav.hints"),
    "/manage/results/analytics/tasks": () => t("manage.nav.analytics.tasks"),
    "/manage/results/analytics/teams": () => t("manage.nav.analytics.teams"),
    "/manage/results/analytics/report": () => t("manage.nav.analytics.report"),
    "/manage/results/table": () => t("manage.nav.table"),
    "/manage/results/screens": () => t("manage.nav.screens"),
    "/manage/participants": () => t("manage.nav.people"),
    "/manage/forms": () => t("manage.nav.surveys"),
    "/manage/teams/fields": () => t("manage.registration.tab.teamFields"),
    "/manage/participants/fields": () => t("manage.registration.tab.participantFields"),
    "/manage/notifications/templates/site": () => t("manage.nav.notificationsOnSite"),
    "/manage/notifications/templates/email": () => t("manage.nav.emailTemplates"),
    "/manage/notifications/banners": () => t("ui.notif.menu.banners"),
    "/manage/notifications/settings": () => t("ui.notif.menu.settings"),
    "/manage/notifications/journal": () => t("ui.notif.menu.journal"),
};

/**
 * The top bar trail of a /manage address: «Section › Page» (a nested page adds its parent page as a link).
 * A top-level page is a single crumb; an unknown address is null, so the bar never names a wrong section.
 */
export function managerCrumbs(pathname: string, pages: ManagePage[], teamMode = true): ManageCrumb[] | null {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    if (path === "/manage/setup") return [{label: t("manage.nav.overview")}];
    if (path === "/manage") return [{label: t("manage.nav.now")}];
    // An individual event names that page after its people.
    const pageName = !teamMode && path === "/manage/results/analytics/teams" ? () => t("manage.nav.analytics.teamsSolo") : pageNames[path];
    const group = sections.find(item => item.pages.includes(path));
    if (pageName && group) return [{label: group.group()}, {label: pageName()}];
    // A template page is named after its signal and sits under its list; a custom template page is named after its kind.
    for (const [base, list] of [["/manage/notifications/templates/site/", "/manage/notifications/templates/site"], ["/manage/notifications/templates/email/", "/manage/notifications/templates/email"]]) {
        if (path === `${base}custom/new`) return [{label: t("ui.notif.menu")}, {label: pageNames[list](), href: list}, {label: t("manage.customTemplates.newTitle")}];
        if (path.startsWith(`${base}custom/`)) return [{label: t("ui.notif.menu")}, {label: pageNames[list](), href: list}, {label: t("manage.customTemplates.editTitle")}];
        if (path.startsWith(base) && path.length > base.length) {
            return [{label: t("ui.notif.menu")}, {label: pageNames[list](), href: list}, {label: signalLabel(decodeURIComponent(path.slice(base.length))).title}];
        }
    }
    const notifications = t("ui.notif.menu");
    if (path === "/manage/notifications/broadcasts/new") return [{label: notifications}, {label: t("ui.notif.menu.broadcasts"), href: "/manage/notifications/broadcasts"}, {label: t("manage.broadcasts.new")}];
    if (path === "/manage/notifications/broadcasts" || path.startsWith("/manage/notifications/broadcasts/")) return [{label: notifications}, {label: t("ui.notif.menu.broadcasts")}];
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
