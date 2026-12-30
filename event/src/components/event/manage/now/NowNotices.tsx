"use client";

import {useContext} from "react";
import {ManagerContext} from "../managerContext";
import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {tPlural} from "@/i18n/t";
import {Megaphone} from "lucide-react";
import {Issue} from "./Issue";
import {EmptyStartIssue} from "./EmptyStartIssue";
import {useQuery} from "@tanstack/react-query";
import {getManageBanners} from "@/api/manageBanners";
import {getManageConfig} from "@/api/manage";
import {getEventExerciseAttachments, getModuleShowing} from "@/api/manageChallenges";
import {usePanelParts} from "@/utils/panelStream";
import {moduleShowingKey, showingEvery} from "../exercises/taskFlagKeys";
import {bannerShowState} from "../broadcasts/bannerModel";
import {infrastructureMismatch} from "../exercises/attachmentModel";

export const bannersKey = (eventID: string) => ["event-now-banners", eventID];

// What is unusual whatever the part of the event: modules that never show, a banner that is on the site now, and tasks that need stands the event
// is not allowed to have. Nothing while loading, without the right to read it, or when all is as usual.
export function NowNotices({eventID, now}: {eventID: string; now: number}) {
    const t = useT()
    const runLive = !!useContext(ManagerContext)?.runLive;
    const banners = useQuery({queryKey: bannersKey(eventID), queryFn: () => getManageBanners(eventID), retry: false, refetchInterval: runLive ? safetyPollMs : 60_000});
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), retry: false});
    const attachments = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), retry: false, enabled: config.data?.InfrastructureAllowed === false});
    const shown = (banners.data ?? []).filter(banner => bannerShowState(banner, now) === "active");
    const blocked = config.data ? (attachments.data ?? []).filter(item => item.Status === 0 && infrastructureMismatch(item, config.data.InfrastructureAllowed)).length : 0;
    const streamed = usePanelParts(eventID).showing;
    const showing = useQuery({queryKey: moduleShowingKey(eventID), queryFn: () => getModuleShowing(eventID), retry: false, refetchInterval: read => showingEvery(read.state.data, Date.now(), streamed)});
    const empty = showing.data?.Finished ? null : showing.data?.Empty;
    // «Showing not chosen» already says it when it is the reason of the empty start.
    const unscheduled = showing.data?.Finished || empty?.Reason === "not_chosen" ? 0 : showing.data?.Unscheduled.length ?? 0;
    return <>
        {empty && <EmptyStartIssue empty={empty} now={now} />}
        {unscheduled > 0 && <Issue href="/manage/modules" title={tPlural("manage.now.issue.unscheduled", unscheduled)} detail={t("manage.now.issue.unscheduledNote")} />}
        {blocked > 0 && <Issue href="/manage/modules" title={t("manage.now.issue.standsNotAllowed", {count: blocked})} />}
        {shown.map(banner => <Issue key={banner.ID} href="/manage/notifications/banners" icon={Megaphone} title={t("manage.now.banner")} detail={banner.Text} />)}
    </>;
}
