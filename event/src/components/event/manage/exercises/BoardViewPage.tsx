"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageConfig, manageConfigInput, putManageConfig, type ManageConfig} from "@/api/manage";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {isVersionConflict} from "@/api/versionConflict";
import {toastFailure} from "@/components/ui/toastApiError";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {BigTaskOrder} from "./BigTaskOrder";
import {BoardColumnsPicture, BoardListPicture, BoardRowsPicture, type BoardTags} from "@ui/format-pictures/FormatPictures";
import {ChoiceTiles} from "@/components/event/manage/ChoiceTiles";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {PageName} from "../PageLine";
import {FormCard} from "@ui/page/FormPage";
import "./challengesManage.css";
import "./boardView.css";
import {taskDifficultyKey} from "@ui/difficulty/difficulty";

type BoardViewName = "list" | "tiles" | "columns";
const pictures = {list: BoardListPicture, tiles: BoardRowsPicture, columns: BoardColumnsPicture};
const views = Object.keys(pictures) as BoardViewName[];

// «Вигляд і порядок»: how the participant board is drawn, and the order of its modules, the same in both views.
export function BoardViewPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const key = ["event-management-config", eventID];
    const config = useQuery({queryKey: key, queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const queue = useRef<Promise<void>>(Promise.resolve());
    const version = useRef(0);

    function save(patch: Partial<Pick<ManageConfig, "BoardView" | "ShowDifficulty" | "ShowTags">>) {
        const current = queryClient.getQueryData<ManageConfig>(key);
        if (!current || !canManage) return;
        const mine = ++version.current;
        const wanted = {...current, ...patch};
        queryClient.setQueryData(key, wanted);
        queue.current = queue.current.then(async () => {
            try {
                const saved = await putManageConfig(eventID, {...manageConfigInput(queryClient.getQueryData<ManageConfig>(key) ?? wanted), ...patch});
                const now = queryClient.getQueryData<ManageConfig>(key);
                savedToast(t, "saved.boardView");
                if (mine === version.current && (saved.BoardView !== now?.BoardView || saved.ShowDifficulty !== now?.ShowDifficulty || saved.ShowTags !== now?.ShowTags)) queryClient.setQueryData(key, saved);
            } catch (failure) {
                if (mine !== version.current) return;
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t(isVersionConflict(failure) ? "manage.settingsConflict" : "manage.boardView.saveFailed"));
            }
        });
    }

    const shown: BoardViewName = config.data?.BoardView ?? "list";
    const levels = config.data?.ShowDifficulty ? {
        easy: t(taskDifficultyKey("easy")), medium: t(taskDifficultyKey("medium")),
        hard: t(taskDifficultyKey("hard")), expert: t(taskDifficultyKey("expert")),
    } : undefined;
    const difficulty = t("manage.exercises.facts.difficulty");
    const tags: BoardTags | undefined = config.data?.ShowTags
        ? [t("manage.boardView.sampleTag.library"), t("manage.boardView.sampleTag.incident"), t("manage.boardView.sampleTag.archive")] : undefined;
    const tagsLabel = t("manage.boardView.tags");
    return <div className="event-manage-settings event-board-view">
        <PageName>{t("manage.nav.exerciseGroups")}</PageName>
        {config.isPending ? <EventLoading event={event} />
            : !config.data ? <EventLoadError message={t("manage.boardView.loadFailed")} error={config.error} onRetry={() => void config.refetch()} />
                : <>
                    <FormCard title={t("manage.boardView.label")} actions={<span className="event-board-view__switch">
                        <EventSwitch checked={config.data.ShowDifficulty} disabled={!canManage} onCheckedChange={checked => save({ShowDifficulty: checked})} label={difficulty} />
                        <ManageFieldHelp title={difficulty} help={t("manage.boardView.difficultyHelp")} />
                        <EventSwitch checked={config.data.ShowTags} disabled={!canManage} onCheckedChange={checked => save({ShowTags: checked})} label={tagsLabel} />
                        <ManageFieldHelp title={tagsLabel} help={t("manage.boardView.tagsHelp")} />
                    </span>}>
                        <ChoiceTiles legend={t("manage.boardView.label")} value={shown} disabled={!canManage} onChange={view => save({BoardView: view})}
                            options={views.map(view => {
                                const Picture = pictures[view];
                                return {value: view, label: t(`manage.boardView.${view}`), line: t(`manage.boardView.${view}Note`), picture: <Picture levels={levels} tags={tags} />};
                            })} />
                    </FormCard>
                    <FormCard title={t("manage.boardView.order")}><BigTaskOrder /></FormCard>
                </>}
    </div>;
}
