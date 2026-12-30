"use client";

import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {useSetup} from "../setup/useSetup";
import type {SetupStep} from "../setup/setupModel";
import {Issue} from "./Issue";

// What «Підготовка» warns about, said again before the start: one source, so «Зараз» never calls it all well beside it.
// The line is titled by the problem; under it, the tasks it is about.
export function SetupWarnings({eventID}: {eventID: string}) {
    const t = useT()
    const setup = useSetup(eventID, true);
    const line = (warning: NonNullable<SetupStep["warning"]>): {title: string; detail?: string} => {
        const {detail, vars} = warning;
        if (detail === "challengesHintsHidden") return {title: tPlural("manage.now.issue.hintsOff", Number(vars!.off)), detail: String(vars!.hidden)};
        if (detail === "challengesHintsFree") return {title: t("manage.now.issue.hintsFree", {count: vars!.costless}), detail: String(vars!.free)};
        if (detail === "challengesHintsBoth") return {title: t("manage.now.issue.hints", {off: vars!.off, free: vars!.costless}), detail: `${vars!.hidden}, ${vars!.free}`};
        return {title: t(`manage.setup.detail.${detail}`, vars)};
    };
    return <>{setup?.steps.map(step => step.warning && <Issue key={step.id} href={step.href} {...line(step.warning)} />)}</>;
}
