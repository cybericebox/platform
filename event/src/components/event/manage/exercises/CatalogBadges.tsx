"use client";

import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {getLocale} from "@/utils/language";
import type {PublishedExerciseChoice} from "@/api/manageChallenges";
import {TipTag} from "./InfrastructureIcon";
import {SuitabilityMark} from "@ui/suitability/SuitabilityMark";

/** The badges of a module in the catalog list: each one says in our tooltip what it means. */
export function CatalogBadges({choice, needsStand}: {choice: PublishedExerciseChoice; needsStand: string | null}) {
    const t = useT()
    const b = "manage.exercises.attachDialog.badge";
    const shown = () => {
        const when = new Intl.DateTimeFormat(getLocale(), {month: "long", year: "numeric"}).format(new Date(choice.LastShownAt!)).replace(/\s*р\.$/, "");
        const times = tPlural("manage.exercises.attachDialog.shown", choice.ShownCount!, {when});
        return choice.ShownEventNames.length ? `${times} · ${t("manage.exercises.attachDialog.shownOwn", {names: choice.ShownEventNames.join(", ")})}` : times;
    };
    return <>
        <TipTag label={t(choice.Scope === "event" ? "manage.exercises.scope.own" : "manage.exercises.scope.catalog")} tip={t(choice.Scope === "event" ? `${b}.ownTip` : `${b}.catalogTip`)} />
        {choice.Suitability === "competition" && <SuitabilityMark value="competition" label={t("manage.exercises.attachDialog.forCompetition")} reason={t(`${b}.competitionTip`)} />}
        {choice.Suitability === "not_for_events" && <SuitabilityMark value="not_for_events" label={t("manage.exercises.attachDialog.notForEvents")}
            reason={choice.StateTask ? t(`${b}.stateTaskTip`, {name: choice.StateTask}) : t(`${b}.stateTip`)} />}
        {needsStand && <TipTag label={t(`${b}.needsStand`)} tip={needsStand} />}
        {choice.ResourceHeavy && <span data-resource-heavy><TipTag label={t("manage.resources.heavy")} tip={t(`${b}.heavyTip`)} /></span>}
        {!!choice.ShownCount && !!choice.LastShownAt && <TipTag label={t(`${b}.shown`)} tip={shown()} />}
        {choice.Attached && <TipTag label={t("manage.exercises.attachDialog.attached")} tip={t(`${b}.attachedTip`)} />}
    </>;
}
