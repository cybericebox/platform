"use client";

import {useT} from "@/i18n/useT";
import type {ModuleShowing} from "@/api/manageChallenges";
import {Issue} from "./Issue";
import {atLabel, timeLabel} from "./nowModel";

// A part at whose start participants see no task: which part, why, and the way to the modules concerned.
export function EmptyStartIssue({empty, now}: {empty: NonNullable<ModuleShowing["Empty"]>; now: number}) {
    const t = useT()
    const coming = Date.parse(empty.Since) > now;
    const vars = {part: empty.PartName, time: timeLabel(empty.Since, now)};
    const title = empty.PartName
        ? t(coming ? "manage.now.empty.partSoon" : "manage.now.empty.part", vars)
        : t(coming ? "manage.now.empty.soon" : "manage.now.empty.now", vars);
    const detail = t(`manage.now.empty.reason.${empty.Reason}`, {when: atLabel(empty.OpensAt, now)});
    const none = empty.Reason === "no_modules";
    const href = none ? "/manage/modules?add=1" : `/manage/modules?select=${empty.ModuleIDs.join(",")}`;
    return <Issue href={href} title={title} detail={detail} action={t(none ? "manage.now.empty.add" : "manage.now.empty.show")} />;
}
