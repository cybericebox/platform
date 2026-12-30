"use client";

import { useT } from "@/i18n/useT"
import {Server} from "lucide-react";
import type {ManageScoring} from "@/api/manage";
import type {EventBoardChallenge} from "@/api/manageChallenges";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {t} from "@/i18n/t";
import {InfoPopover} from "./CatalogStats";
import type {StandReadiness} from "./taskRowModel";

// The stand of a module in the table: the stand sign, with what it is in our tooltip.
export function StandSign({ready}: {ready: StandReadiness | null}) {
    const t = useT()
    const text = t(ready === "ready" ? "manage.challenges.task.standReady" : ready === "notReady" ? "manage.challenges.task.standNotReady" : "manage.exercises.col.hasStand");
    return <EventTooltip content={text}>{id => <span className={`event-stand-sign${ready === "notReady" ? " is-warn" : ""}`} role="img" tabIndex={0} aria-label={text} aria-describedby={id}><Server size={16} aria-hidden="true" /></span>}</EventTooltip>;
}

type Profile = {Mode: number; MinPercent: number};

// “Static · 300 points”, “Dynamic · 500 points, minimum 20%”; points null: the event's, where each task has its own.
function profileText(profile: Profile, points: number | null): string {
    if (profile.Mode !== 0) return points === null ? t("manage.exercises.scoringInfo.dynamicOwn", {min: profile.MinPercent}) : t("manage.challenges.scoring.summaryDynamic", {max: points, min: profile.MinPercent});
    return points === null ? t("manage.exercises.scoringInfo.staticOwn") : t("manage.challenges.scoring.summaryStatic", {points});
}

const decayText = (mode: number) => mode !== 0 ? t("manage.exercises.scoringInfo.decay", {decay: t(`manage.challenges.scoring.decay.${mode}`)}) : null;

// The set's scoring in one word: its tasks' own scoring when any has one (and the event does not force its own).
const ownScoring = (tasks: EventBoardChallenge[], scoring: ManageScoring) => !scoring.ForceEventScoring && tasks.some(task => task.ScoringOverride);

export function scoringBadge(tasks: EventBoardChallenge[], scoring: ManageScoring): string {
    return ownScoring(tasks, scoring) ? t("manage.challenges.task.ownScoring") : t("manage.challenges.task.scoringEvent");
}

// The scoring badge of a set card; a click or tap opens the details: the event's scoring, and every task's own one.
export function ScoringPopover({tasks, scoring}: {tasks: EventBoardChallenge[]; scoring: ManageScoring}) {
    const t = useT()
    const badge = scoringBadge(tasks, scoring);
    const own = scoring.ForceEventScoring ? [] : tasks.filter(task => task.ScoringOverride);
    const eventDecay = decayText(scoring.Mode);
    return <InfoPopover label={t("manage.exercises.scoringInfo.open", {badge})} title={t("manage.exercises.scoringInfo.title")} triggerClassName="ib-tag ib-tag--sm event-set-popover__badge"
        trigger={<><span className="event-set-popover__long">{badge}</span><span className="event-set-popover__short" aria-hidden="true">{t(ownScoring(tasks, scoring) ? "manage.exercises.scoringInfo.ownShort" : "manage.exercises.scoringInfo.eventShort")}</span></>}>
        <p className="event-set-popover__line">{t("manage.exercises.scoringInfo.event", {summary: profileText(scoring, null)})}</p>
        {eventDecay && <p className="event-set-popover__note">{eventDecay}</p>}
        {scoring.ForceEventScoring && <p className="event-set-popover__note">{t("manage.challenges.task.scoringForcedNotice")}</p>}
        {own.length > 0 && <>
            <p className="event-set-popover__line">{t("manage.exercises.scoringInfo.tasks")}</p>
            <ul className="event-subtask-count__list">{own.map(task => {
                const override = task.ScoringOverride!;
                const decay = decayText(override.Mode);
                return <li key={task.ID}>{t("manage.exercises.scoringInfo.task", {name: task.Snapshot.name, summary: profileText(override, task.Points)})}{decay && <span className="event-set-popover__note"> · {decay}</span>}</li>;
            })}</ul>
        </>}
    </InfoPopover>;
}
