"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {Info, TriangleAlert} from "lucide-react";
import {getModuleShowing} from "@/api/manageChallenges";
import {usePanelParts} from "@/utils/panelStream";
import {moduleShowingKey, showingEvery} from "./exercises/taskFlagKeys";

/**
 * Over every page of the organisers once the event runs and participants see no module: a warning, or, when the first
 * show is planned, a calm line saying when.
 */
export function ModulesBar({eventID}: {eventID: string}) {
    const t = useT()
    const streamed = usePanelParts(eventID).showing;
    const query = useQuery({queryKey: moduleShowingKey(eventID), queryFn: () => getModuleShowing(eventID), refetchInterval: read => showingEvery(read.state.data, Date.now(), streamed), retry: false});
    const data = query.data;
    if (!data || !data.Started || data.Finished || data.Visible > 0) return null;

    const planned = data.NextShowAt
        ? t("manage.modulesBar.next", {time: new Date(data.NextShowAt).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"})})
        : data.AwaitingButton ? t("manage.modulesBar.button") : "";
    return <div className={`ib-banner ${planned ? "ib-banner--info" : "ib-banner--warning"} event-modules-bar`} role={planned ? "status" : "alert"}>
        <span className="ib-banner__icon">{planned ? <Info aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}</span>
        <span className="ib-banner__text"><span className="ib-banner__title">{planned || t("manage.modulesBar.none")}</span></span>
        <Link className="ib-btn ib-btn--sm event-modules-bar__link" href="/manage/modules">{t("manage.modulesBar.open")}</Link>
    </div>;
}
