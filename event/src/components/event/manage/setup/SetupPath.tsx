"use client";

import {useState} from "react";
import Link from "next/link";
import {ArrowRight, Check, Plus, TriangleAlert} from "lucide-react";
import {useQuery} from "@tanstack/react-query";
import {getManageConfig, getManageLifecycle} from "@/api/manage";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useManager} from "@/components/event/manage/ManagerShell";
import {PageName} from "@/components/event/manage/PageLine";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {getLocale} from "@/utils/language";
import {adminOrigin} from "@/utils/origins";
import {getCurrentUser} from "@/api/clientAuth";
import {useAnalyticsAccess} from "../analytics/useAnalyticsAccess";
import {menuPlace, visibleMenu} from "../managerMenu";
import {isJuryView} from "../managerContext";
import {obligatory, type SetupStage, type SetupStep} from "./setupModel";
import {useSetup} from "./useSetup";
import "./setup.css";

const stages: SetupStage[] = ["basics", "participation", "tasks", "site", "publish"];
const isOpen = (step: SetupStep) => step.status !== "done" && obligatory(step);
const DEMO = "/manage/modules/demo";
const SETTINGS = "event.settings.update";
// The right that saves each step; the pages themselves are read only without the right to the settings, staff apart.
const saves: Record<SetupStep["id"] | "demo", string> = {
    description: SETTINGS, participation: SETTINGS, registration: SETTINGS, schedule: SETTINGS, appearance: SETTINGS, mail: SETTINGS, publish: SETTINGS,
    challenges: "event.tasks.update", scoring: "event.tasks.update", demo: "event.tasks.update", pages: "event.pages.update",
    resources: "event.labs.update", stands: "event.labs.update", results: "event.scoreboard.update", staff: "event.staff.update",
};

function useMayDo() {
    const {canManage, keys} = useManager();
    return (id: keyof typeof saves) => {
        const has = keys ? keys.includes(saves[id]) : canManage;
        return id === "staff" ? has : canManage && has;
    };
}

// Whether the viewer has the section of an address: the same rule the menu follows. Without it a step shows its state only.
function useMayOpen(eventID: string, infrastructure: boolean, teams: boolean) {
    const {canManage, keys} = useManager();
    const jury = isJuryView(keys);
    const analytics = useAnalyticsAccess(eventID, !jury);
    const menu = visibleMenu({jury, canManage, keys, infrastructure, sensitive: !!analytics.data?.Sensitive, analytics: !!analytics.data?.Sections, teams});
    const seen = new Set([...menu.top, ...menu.groups.flatMap(group => group.items)].map(item => item.id));
    return (href: string) => {
        const place = menuPlace(href);
        return place ? seen.has(place.item.id) : canManage;
    };
}

// «Підготовка»: the way of the event by stages, a column each, with what is left to do on top. Every state and fact comes
// from the readiness rules of the set-up model; the page adds no rule of its own.
export function SetupPath() {
    const t = useT();
    const {event} = useManager();
    const eventID = event.EventID;
    const setup = useSetup(eventID, true, !!event.LogoURL);
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), refetchOnWindowFocus: false});
    const profile = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    // The moment the page was opened: the count to the start is words, not a clock.
    const [now] = useState(() => Date.now());
    const mayOpen = useMayOpen(eventID, !!config.data?.InfrastructureAllowed, event.Participation === 1);

    const mayDo = useMayDo();

    if (config.isError || lifecycle.isError) return <div className="event-manage-setup"><EventLoadError message={t("manage.overview.loadError")} error={config.error ?? lifecycle.error} onRetry={() => { void config.refetch(); void lifecycle.refetch(); }} /></div>;
    if (!setup || !config.data || !lifecycle.data) return <EventLoading event={event} label={t("manage.overview.loading")} />;

    const {steps, summary} = setup;
    const status = lifecycle.data.Status;
    const before = status === "not_published" || status === "published";
    const finished = !before && status !== "started";
    const next = summary.next;
    const left = summary.total - summary.done;
    // The year is said only when it is not this one; a date never breaks, so a range wraps at its dash.
    const stamp = (value: string | number) => {
        const date = new Date(value);
        return new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", ...(date.getFullYear() === new Date(now).getFullYear() ? {} : {year: "numeric"}), hour: "2-digit", minute: "2-digit"}).format(date).replaceAll(" ", "\u00a0");
    };
    const fact = (step: SetupStep) => step.detail === "staffMany" ? tPlural("manage.setup.detail.staffMany", Number(step.vars?.count ?? 0))
        : t(`manage.setup.detail.${step.detail}`, step.vars && Object.fromEntries(Object.entries(step.vars).map(([key, value]) => [key, key === "start" || key === "finish" ? stamp(value) : value])));
    // Modules that are there but not shown ask for the showing, not for more modules.
    // «Add modules» only when there are none.
    const variant = (step: SetupStep, group: "action" | "left") => step.detail === "challengesNotShown" ? "showing" : group === "action" && step.id === "challenges" && step.detail !== "challengesNone" ? "modules" : step.id;
    const word = (step: SetupStep, group: "action" | "left") => t(`manage.setup.${group}.${variant(step, group)}`);

    const title = finished ? t("manage.setup.title.finished")
        : left === 0 ? t(status === "started" ? "manage.setup.title.running" : "manage.setup.title.ready")
        : left === 1 && next ? t("manage.setup.title.one", {name: word(next, "left")}) : tPlural("manage.setup.title.left", left);
    const startsIn = lifecycle.data.StartAt ? Date.parse(lifecycle.data.StartAt) - now : null;
    const sub = finished ? t("manage.setup.sub.finished") : status === "started" ? t("manage.setup.sub.running")
        : startsIn === null ? t("manage.setup.sub.noStart") : startsIn <= 0 ? t("manage.setup.sub.startPassed")
        : t("manage.setup.sub.startsIn", {days: Math.floor(startsIn / 86_400_000), hours: Math.floor(startsIn / 3_600_000) % 24});
    const main = !finished && next
        ? mayDo(next.id) ? <Link className="ib-btn ib-btn--primary" href={next.href}>{word(next, "action")}</Link> : null
        : <Link className="ib-btn ib-btn--primary" href="/manage">{t("manage.setup.home")}</Link>;

    const link = (href: string, label: string) => <Link className="event-path__go" href={href}>{label}<ArrowRight aria-hidden="true" /></Link>;
    const card = (step: SetupStep) => {
        // After the event nothing is a warning any more.
        const open = !finished && isOpen(step);
        const state = step.status === "done" ? "done" : open ? "required" : "optional";
        const Mark = state === "done" ? Check : state === "required" ? TriangleAlert : Plus;
        return <li key={step.id} className={`event-path__card is-${state}`}>
            <div className="event-path__name"><h3>{t(`manage.setup.step.${step.id}`)}</h3><Mark role="img" aria-label={t(`manage.setup.mark.${state}`)} /></div>
            <p>{fact(step)}</p>
            {open && <p className="event-path__hint">{t(`manage.setup.hint.${step.id}`)}</p>}
            {step.warning && !finished && <p className="event-path__hint" role="note">{t(`manage.setup.detail.${step.warning.detail}`, step.warning.vars)}{step.warning.href && mayOpen(step.warning.href) && mayDo(step.id) && <> <Link href={step.warning.href}>{t(`manage.setup.detail.${step.warning.link}`)}</Link></>}</p>}
            {mayOpen(step.href) && link(step.href, t(finished || !mayDo(step.id) ? "manage.setup.link.view" : state === "done" ? "manage.setup.link.change" : state === "required" ? "manage.setup.link.do" : "manage.setup.link.set"))}
        </li>;
    };
    const platformStaff = !!profile.data && profile.data.Role !== "user";
    const after = [
        {id: "results", text: t(`manage.setup.detail.${(["resultsStaff", "resultsParticipants", "resultsPublic"] as const)[config.data.ScoreboardVisibility] ?? "resultsStaff"}`), href: mayOpen("/manage/results/visibility") ? "/manage/results/visibility" : null},
        {id: "report", text: t("manage.setup.after.report.text"), href: mayOpen("/manage/results/analytics/report") ? "/manage/results/analytics/report" : null},
        // A copy is a new event: it is made in the platform panel, by who may work there.
        {id: "copy", text: t("manage.setup.after.copy.text"), href: platformStaff && adminOrigin ? `${adminOrigin}/events` : null},
    ];

    return <div className="event-manage-setup event-path">
        <PageName>{t("manage.nav.prepare")}</PageName>
        <section className="event-path__head" aria-label={title}>
            <div className="event-path__summary"><h2>{title}</h2><p>{sub}</p></div>
            {main}
            {!finished && <>
                <progress value={summary.done} max={summary.total || 1} aria-label={t("manage.overview.requiredSteps")} />
                <p>{t("manage.setup.count", {done: summary.done, total: summary.total})}</p>
            </>}
        </section>
        {finished && <section className="event-path__after" aria-labelledby="setup-after">
            <h2 id="setup-after">{t("manage.setup.after.title")}</h2>
            <ul>{after.map(item => <li key={item.id} className="event-path__card">
                <h3>{t(`manage.setup.after.${item.id}.name`)}</h3>
                <p>{item.text}</p>
                {item.href && link(item.href, t(item.id === "results" && !mayDo("results") ? "manage.setup.link.view" : `manage.setup.after.${item.id}.link`))}
            </li>)}</ul>
        </section>}
        <div className="event-path__stages">
            {stages.map((stage, index) => {
                const own = steps.filter(step => step.stage === stage);
                const done = own.filter(step => step.status === "done").length;
                const tone = done === own.length ? " is-done" : !finished && own.some(isOpen) ? " is-required" : "";
                return <section key={stage} className={`event-path__stage${tone}`} aria-labelledby={`setup-stage-${stage}`}>
                    <header><h2 id={`setup-stage-${stage}`}>{index + 1}. {t(`manage.setup.stage.${stage}`)}</h2><span>{t("manage.setup.progress", {done, total: own.length})}</span></header>
                    <ul>
                        {own.map(card)}
                        {stage === "publish" && !finished && <li className="event-path__card is-optional">
                            <div className="event-path__name"><h3>{t("manage.setup.demo.name")}</h3></div>
                            <p>{t("manage.setup.demo.text")}</p>
                            {mayOpen(DEMO) && link(DEMO, t(mayDo("demo") ? "manage.setup.demo.link" : "manage.setup.link.view"))}
                        </li>}
                    </ul>
                </section>;
            })}
        </div>
        <p className="event-path__legend">
            <span><TriangleAlert aria-hidden="true" />{t("manage.setup.mark.required")}</span>
            <span><Plus aria-hidden="true" />{t("manage.setup.mark.optional")}</span>
            <span><Check aria-hidden="true" />{t("manage.setup.mark.done")}</span>
        </p>
    </div>;
}
