"use client";

import {useState} from "react";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {TriangleAlert} from "lucide-react";
import {getHiddenTasks, intendHiddenTasks, showHiddenTasks, type HiddenTasks} from "@/api/manageChallenges";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {hiddenTasksKey} from "./exercises/taskFlagKeys";

/**
 * A warning over every page of the organisers while participants would see hidden tasks or none at all, before the start
 * and after it. “As intended” keeps it silent until the hidden set changes.
 */
export function HiddenTasksBar({eventID, canManage}: {eventID: string; canManage: boolean}) {
    const queryClient = useQueryClient();
    const key = hiddenTasksKey(eventID);
    const query = useQuery({queryKey: key, queryFn: () => getHiddenTasks(eventID), refetchInterval: 30_000, retry: false});
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);

    const data = query.data;
    if (!data || data.Finished) return null;
    const none = data.Total === 0;
    if (!none && (data.Hidden === 0 || data.Intended)) return null;

    async function show() {
        setBusy(true);
        try {
            queryClient.setQueryData<HiddenTasks>(key, await showHiddenTasks(eventID));
            setAsking(false);
            // The task pages show the sets as they are now.
            await queryClient.invalidateQueries({queryKey: ["event-exercise-boards", eventID]});
        } catch (error) {
            setAsking(false);
            toastFailure(error, t("manage.hiddenTasks.showFailed"));
        } finally {setBusy(false);}
    }

    function intend() {
        queryClient.setQueryData<HiddenTasks>(key, current => current && {...current, Intended: true});
        void intendHiddenTasks(eventID).then(saved => queryClient.setQueryData<HiddenTasks>(key, saved)).catch(async error => {
            await queryClient.invalidateQueries({queryKey: key});
            toastFailure(error, t("manage.hiddenTasks.intendFailed"));
        });
    }

    return <div className="ib-banner ib-banner--warning event-hidden-tasks" role="alert">
        <span className="ib-banner__icon"><TriangleAlert aria-hidden="true" /></span>
        <span className="ib-banner__text"><span className="ib-banner__title">{none ? t("manage.hiddenTasks.none") : t("manage.hiddenTasks.count", {count: data.Hidden})}</span></span>
        {canManage && <span className="event-hidden-tasks__actions">
            {none
                ? <Link className="ib-btn ib-btn--sm ib-btn--primary" href="/manage/exercises">{t("manage.hiddenTasks.add")}</Link>
                : <>
                    <button type="button" className="ib-btn ib-btn--sm ib-btn--primary" onClick={() => setAsking(true)}>{t("manage.hiddenTasks.showAll")}</button>
                    <button type="button" className="ib-btn ib-btn--sm" onClick={intend}>{t("manage.hiddenTasks.intended")}</button>
                </>}
        </span>}
        <ConfirmDialog open={asking} onCancel={() => setAsking(false)} busy={busy} title={t("manage.hiddenTasks.confirmTitle")}
            description={t("manage.hiddenTasks.confirmDescription", {count: data.Hidden})} confirmLabel={t("manage.hiddenTasks.showAll")}
            busyLabel={t("manage.hiddenTasks.showing")} onConfirm={() => void show()} />
    </div>;
}
