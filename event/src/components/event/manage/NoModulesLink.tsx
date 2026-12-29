"use client";

import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {getEventExerciseAttachments} from "@/api/manageChallenges";
import {useT} from "@/i18n/useT";

// Under an empty list that stays empty because the event has no module: the way to add one, with the choice open.
export function NoModulesLink({eventID, canManage}: {eventID: string; canManage: boolean}) {
    const t = useT()
    const modules = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), enabled: canManage, retry: false, refetchOnWindowFocus: false});
    if (!canManage || modules.data?.length !== 0) return null;
    return <Link className="ib-btn ib-btn--primary" href="/manage/modules?add=1">{t("manage.exercises.attach")}</Link>;
}
