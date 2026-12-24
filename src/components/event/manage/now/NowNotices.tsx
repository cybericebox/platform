"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {Megaphone, TriangleAlert} from "lucide-react";
import {useQuery} from "@tanstack/react-query";
import {getManageBanners} from "@/api/manageBanners";
import {getManageConfig} from "@/api/manage";
import {getEventExerciseAttachments, getModuleShowing} from "@/api/manageChallenges";
import {moduleShowingKey} from "../exercises/taskFlagKeys";
import {bannerShowState} from "../broadcasts/bannerModel";
import {infrastructureMismatch} from "../exercises/attachmentModel";

export const bannersKey = (eventID: string) => ["event-now-banners", eventID];

// What is unusual whatever the part of the event: modules that never show, a banner that is on the site now, and tasks that need stands the event
// is not allowed to have. Nothing while loading, without the right to read it, or when all is as usual.
export function NowNotices({eventID, now}: {eventID: string; now: number}) {
    const t = useT()
    const banners = useQuery({queryKey: bannersKey(eventID), queryFn: () => getManageBanners(eventID), retry: false, refetchInterval: 30_000});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), retry: false});
    const attachments = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), retry: false, enabled: config.data?.InfrastructureAllowed === false});
    const shown = (banners.data ?? []).filter(banner => bannerShowState(banner, now) === "active");
    const blocked = config.data ? (attachments.data ?? []).filter(item => item.Status === 0 && infrastructureMismatch(item, config.data.InfrastructureAllowed)).length : 0;
    const showing = useQuery({queryKey: moduleShowingKey(eventID), queryFn: () => getModuleShowing(eventID), retry: false, refetchInterval: 30_000});
    const unscheduled = showing.data?.Finished ? 0 : showing.data?.Unscheduled.length ?? 0;
    return <>
        {unscheduled > 0 && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/exercises"><b>{t("manage.now.issue.unscheduled", {count: unscheduled})}</b></Link></div></div>}
        {blocked > 0 && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/exercises"><b>{t("manage.now.issue.standsNotAllowed", {count: blocked})}</b></Link></div></div>}
        {shown.map(banner => <div className="event-now__issue" key={banner.ID}><Megaphone className="ib-icon" aria-hidden="true" /><div><Link href="/manage/banners"><b>{t("manage.now.banner")}</b></Link><small>{banner.Text}</small></div></div>)}
    </>;
}
