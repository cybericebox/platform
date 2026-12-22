"use client";

import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageConfig, manageConfigInput, putManageConfig, type ManageConfig} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {isVersionConflict} from "@/api/versionConflict";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {BigTaskOrder} from "./BigTaskOrder";
import {ChallengeGroupsManager} from "./ChallengeGroupsManager";
import "./challengesManage.css";

type BoardViewName = "list" | "tiles";
const views: BoardViewName[] = ["list", "tiles"];

// «Вигляд і порядок»: how the participant board is drawn, and the order of what it shows. The groups belong to the tiles
// only; they are kept while the list is chosen.
export function BoardViewPage() {
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const key = ["event-management-config", eventID];
    const config = useQuery({queryKey: key, queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const queue = useRef<Promise<void>>(Promise.resolve());
    const version = useRef(0);

    function choose(view: BoardViewName) {
        const current = queryClient.getQueryData<ManageConfig>(key);
        if (!current || !canManage) return;
        const mine = ++version.current;
        const wanted = {...current, BoardView: view};
        queryClient.setQueryData(key, wanted);
        queue.current = queue.current.then(async () => {
            try {
                const saved = await putManageConfig(eventID, {...manageConfigInput(queryClient.getQueryData<ManageConfig>(key) ?? wanted), BoardView: view});
                if (mine === version.current && saved.BoardView !== queryClient.getQueryData<ManageConfig>(key)?.BoardView) queryClient.setQueryData(key, saved);
            } catch (failure) {
                if (mine !== version.current) return;
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t(isVersionConflict(failure) ? "manage.settingsConflict" : "manage.boardView.saveFailed"));
            }
        });
    }

    const shown: BoardViewName = config.data?.BoardView ?? "list";
    return <div className="event-manage-settings event-challenge-manager">
        <header className="event-manage-heading"><div><h1>{t("manage.nav.exerciseGroups")}</h1></div></header>
        {config.isPending ? <EventLoading event={event} />
            : !config.data ? <EventLoadError message={t("manage.boardView.loadFailed")} error={config.error} onRetry={() => void config.refetch()} />
                : <div className="event-board-view">
                    <section className="event-manage-section">
                        <div className="event-manage-choice-group" role="radiogroup" aria-label={t("manage.boardView.label")}>
                            {views.map(view => <label key={view}><input type="radio" name="board-view" checked={shown === view} disabled={!canManage} onChange={() => choose(view)} /><span><strong>{t(`manage.boardView.${view}`)}</strong><small>{t(`manage.boardView.${view}Note`)}</small></span></label>)}
                        </div>
                    </section>
                    {shown === "tiles" ? <ChallengeGroupsManager /> : <BigTaskOrder />}
                </div>}
    </div>;
}
