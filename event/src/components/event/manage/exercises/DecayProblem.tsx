"use client";

import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {getManageStages} from "@/api/manageStages";
import {useT} from "@/i18n/useT";
import "./challengesManage.css";

// The parts of the event, in time order: what a time decay is checked against. A failed read leaves the server to judge.
export const useDecayParts = (eventID: string) => useQuery({queryKey: ["event-management-stages", eventID], queryFn: () => getManageStages(eventID), refetchOnWindowFocus: false, retry: false});

// Why the chosen way cannot run, under its list, with the way to the page that changes it.
export function DecayProblem({id, text}: {id?: string; text: string}) {
    const t = useT()
    if (!text) return null;
    return <p id={id} className="event-manage-validation event-decay-problem" role="alert">{text} <Link href="/manage/schedule">{t("manage.scoring.toSchedule")}</Link></p>;
}
