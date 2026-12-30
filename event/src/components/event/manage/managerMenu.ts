import {ArrowUpDown, Blocks, CalendarClock, CalendarDays, ChartBar, ChartColumn, ClipboardCheck, ClipboardList, Eye, FlaskConical, HardDrive, House, Lightbulb, LayoutDashboard, LayoutTemplate, ListChecks, ListOrdered, ListTodo, MessageSquareWarning, MonitorPlay, Puzzle, Scale, Settings2, Shapes, ShieldCheck, Target, Trophy, UserPlus, Users, type LucideIcon} from "lucide-react";
import {sectionIcons} from "@ui/icons/sections";
import {NOTIFICATION_GROUP, NOTIFICATION_PAGES} from "@ui/notifications/menu";
import {t} from "@/i18n/t";

// The organizer's menu as data: what stands in the side menu, the pages behind one item as its tabs, and who sees each.
// Every address keeps working: a tab is the page it always was, only reached from its item.

// Who may see an entry; all of them must hold.
export type MenuNeeds = {infrastructure?: boolean; sensitive?: boolean; analytics?: boolean; teams?: boolean; key?: string};
export type MenuTab = {href: string; label: () => string; needs?: MenuNeeds; soloLabel?: () => string};
// soloLabel: the name of the item in an individual event.
export type MenuItem = {id: string; icon: LucideIcon; label: () => string; soloLabel?: () => string; tabs: MenuTab[]; jury?: boolean};
export type MenuGroup = {id: string; icon: LucideIcon; label: () => string; items: MenuItem[]};

// What is known about the viewer and the event.
export type MenuViewer = {jury: boolean; canManage: boolean; keys?: string[]; infrastructure: boolean; sensitive: boolean; analytics: boolean; teams: boolean};

const tab = (href: string, label: () => string, needs?: MenuNeeds): MenuTab => ({href, label, ...(needs ? {needs} : {})});
// An item of one page: the item and its page carry one name.
const page = (id: string, icon: LucideIcon, href: string, label: () => string, needs?: MenuNeeds): MenuItem => ({id, icon, label, tabs: [tab(href, label, needs)]});

export const topMenu: MenuItem[] = [
    page("prepare", ListTodo, "/manage/setup", () => t("manage.nav.prepare")),
    page("now", LayoutDashboard, "/manage", () => t("manage.nav.now")),
];

export const menuGroups: MenuGroup[] = [
    {id: "event", icon: CalendarDays, label: () => t("manage.nav.group.event"), items: [
        page("general", Settings2, "/manage/settings", () => t("manage.nav.settings")),
        page("time", CalendarClock, "/manage/schedule", () => t("manage.nav.schedule")),
        page("staff", sectionIcons.staff, "/manage/staff", () => t("manage.nav.staff"), {key: "event.staff.read"}),
        page("journal", sectionIcons.actionJournal, "/manage/journal", () => t("manage.nav.eventJournal")),
    ]},
    {id: "participation", icon: Users, label: () => t("manage.nav.group.participation"), items: [
        page("format", Shapes, "/manage/participation", () => t("manage.nav.participationSettings")),
        // The lists and what each of them is asked, as tabs of one page.
        {id: "people", icon: sectionIcons.people, label: () => t("manage.nav.teamsAndPeople"), soloLabel: () => t("manage.nav.people"), tabs: [
            tab("/manage/teams", () => t("manage.nav.teams"), {teams: true, key: "event.teams.read"}),
            tab("/manage/participants", () => t("manage.nav.people"), {key: "event.participants.list"}),
            tab("/manage/teams/fields", () => t("manage.registration.tab.teamFields"), {teams: true, key: "event.forms.read"}),
            tab("/manage/participants/fields", () => t("manage.registration.tab.participantFields"), {key: "event.forms.read"}),
        ]},
        page("registration", UserPlus, "/manage/registration", () => t("manage.nav.registration")),
        page("forms", ClipboardList, "/manage/forms", () => t("manage.nav.surveys")),
    ]},
    {id: "challenges", icon: Puzzle, label: () => t("manage.nav.group.challenges"), items: [
        page("scoring", Target, "/manage/modules/scoring", () => t("manage.nav.challengeSettings")),
        page("modules", Blocks, "/manage/modules", () => t("manage.nav.modules")),
        page("order", ArrowUpDown, "/manage/modules/order", () => t("manage.nav.exerciseGroups")),
        page("demo", FlaskConical, "/manage/modules/demo", () => t("manage.nav.tab.testModules")),
    ]},
    {id: "control", icon: ShieldCheck, label: () => t("manage.nav.group.control"), items: [
        page("attempts", ListChecks, "/manage/attempts", () => t("manage.nav.submissions")),
        page("hints", Lightbulb, "/manage/hints", () => t("manage.nav.hints")),
        {...page("fairplay", Scale, "/manage/fairplay", () => t("manage.violations.title"), {sensitive: true}), jury: true},
        {...page("reports", MessageSquareWarning, "/manage/fairplay/reports", () => t("manage.fairplay.tab.reports"), {sensitive: true}), jury: true},
        page("stands", sectionIcons.labs, "/manage/stands", () => t("manage.nav.labs"), {infrastructure: true}),
        page("resources", HardDrive, "/manage/resources", () => t("manage.nav.resources"), {infrastructure: true}),
    ]},
    {id: "results", icon: Trophy, label: () => t("manage.nav.group.results"), items: [
        page("visibility", Eye, "/manage/results/visibility", () => t("manage.nav.tab.visibility")),
        page("results", ListOrdered, "/manage/results/table", () => t("manage.nav.table")),
        page("live", MonitorPlay, "/manage/results/screens", () => t("manage.nav.screens")),
    ]},
    {id: "analytics", icon: sectionIcons.analytics, label: () => t("manage.nav.group.analytics"), items: [
        page("analytics-tasks", ChartColumn, "/manage/results/analytics/tasks", () => t("manage.nav.analytics.tasks"), {analytics: true}),
        {id: "analytics-teams", icon: ChartBar, label: () => t("manage.nav.analytics.teams"), tabs: [{...tab("/manage/results/analytics/teams", () => t("manage.nav.analytics.teams"), {analytics: true}), soloLabel: () => t("manage.nav.analytics.teamsSolo")}]},
        page("analytics-report", ClipboardCheck, "/manage/results/analytics/report", () => t("manage.nav.analytics.report"), {analytics: true}),
    ]},
    // The group of the organizer's own pages: the shell adds them and «add a page» under the home page.
    {id: "pages", icon: LayoutTemplate, label: () => t("manage.nav.pages"), items: [
        page("landing", House, "/manage/content/landing", () => t("manage.nav.landing")),
    ]},
    // The same list as in the platform panel (@ui/notifications/menu); templates are one item with two channels.
    {id: "notifications", icon: NOTIFICATION_GROUP.icon, label: () => t(NOTIFICATION_GROUP.label), items: NOTIFICATION_PAGES.map(entry => entry.id === "templates"
        ? {id: entry.id, icon: entry.icon, label: () => t(entry.label), tabs: [
            tab("/manage/notifications/templates/email", () => t("manage.nav.templatesEmail")),
            tab("/manage/notifications/templates/site", () => t("manage.nav.templatesInApp")),
        ]}
        : page(entry.id, entry.icon, `/manage/notifications/${entry.path}`, () => t(entry.label)))},
];

function sees(viewer: MenuViewer, needs?: MenuNeeds): boolean {
    if (!needs) return true;
    return (!needs.teams || viewer.teams) && (!needs.infrastructure || viewer.infrastructure) && (!needs.sensitive || viewer.sensitive) && (!needs.analytics || viewer.analytics)
        && (!needs.key || (viewer.keys ? viewer.keys.includes(needs.key) : viewer.canManage));
}

// The item with the tabs this viewer may open; null when there is none. A juror gets their pages only.
function visibleItem(item: MenuItem, viewer: MenuViewer): MenuItem | null {
    if (viewer.jury && !item.jury) return null;
    const tabs = item.tabs.filter(entry => viewer.jury || sees(viewer, entry.needs));
    return tabs.length ? {...item, label: !viewer.teams && item.soloLabel ? item.soloLabel : item.label, tabs} : null;
}

const present = <T>(value: T | null): value is T => value !== null;

export function visibleMenu(viewer: MenuViewer): {top: MenuItem[]; groups: MenuGroup[]} {
    return {
        top: topMenu.map(item => visibleItem(item, viewer)).filter(present),
        groups: menuGroups.map(group => ({...group, items: group.items.map(item => visibleItem(item, viewer)).filter(present)})).filter(group => group.items.length > 0),
    };
}

export type MenuPlace = {group: string | null; item: MenuItem; tab: MenuTab};

// Where an address stands in the menu: the longest tab address that holds it; a tab with a query needs the query too.
export function menuPlace(pathname: string, search = ""): MenuPlace | null {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    const query = new URLSearchParams(search);
    let best: (MenuPlace & {weight: number}) | null = null;
    const all = [...topMenu.map(item => ({group: null as string | null, item})), ...menuGroups.flatMap(group => group.items.map(item => ({group: group.id, item})))];
    for (const {group, item} of all) {
        for (const entry of item.tabs) {
            const [address, params] = entry.href.split("?");
            // «/manage» holds no other page: every page lives under it.
            if (path !== address && (address === "/manage" || !path.startsWith(`${address}/`))) continue;
            if (params && [...new URLSearchParams(params)].some(([key, value]) => query.get(key) !== value)) continue;
            const weight = address.length * 2 + (params ? 1 : 0);
            if (!best || weight > best.weight) best = {group, item, tab: entry, weight};
        }
    }
    return best ? {group: best.group, item: best.item, tab: best.tab} : null;
}
