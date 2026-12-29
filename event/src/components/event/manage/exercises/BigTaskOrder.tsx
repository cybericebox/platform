"use client";

import { useT } from "@/i18n/useT"
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import Link from "next/link";
import {cn} from "@/utils/cn";
import {useModuleOrder} from "./useModuleOrder";
import {averageLevel} from "./CatalogStats";
import {SHOWING, showingOf, showingShort} from "./showingModel";
import {SortableList} from "./SortableList";
import {useBoardSets} from "./useBoardSets";
import {moduleDifficultyKey} from "@ui/difficulty/difficulty";

// The order of the big tasks, the one the participant list follows. A move shows at once; the writes go one after another,
// each with the version the one before it got.
export function BigTaskOrder() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const {query: attachments, items, reorder} = useModuleOrder(eventID, canManage);
    // The points stand on the tasks of each module; the list shows without them.
    const board = useBoardSets(eventID);
    const points = new Map((board.sets.data ?? []).map(set => [set.attachment.ID, set.challenges.reduce((sum, challenge) => sum + challenge.Points, 0)]));

    if (attachments.isPending) return <EventLoading event={event} />;
    if (attachments.isError && !attachments.data) return <EventLoadError message={t("manage.exercises.loadFailed")} error={attachments.error} onRetry={() => void attachments.refetch()} />;
    if (items.length === 0) return <div className="event-board-order"><EmptyState picture="table" message={t("manage.boardView.noModules")}
        action={<Link className="ib-btn" href="/manage/modules">{t("manage.boardView.goModules")}</Link>} /></div>;
    const columns = [t("manage.exercises.col.tasks"), t("manage.exercises.col.points"), t("manage.exercises.facts.difficulty"), t("manage.showing.label")];
    return <div className="event-board-order">
        <div className="event-board-order__head" aria-hidden="true"><span>№</span><span>{t("manage.exercises.col.module")}</span>{columns.map(column => <span key={column}>{column}</span>)}</div>
        <SortableList numbered ariaLabel={t("manage.boardView.order")} items={items}
            itemID={item => item.ID} itemName={item => item.ExerciseName || t("manage.exercises.set")} disabled={!canManage} onReorder={reorder}
            renderItem={item => {
                const facts = [
                    item.TaskCount ?? "—",
                    points.get(item.ID) ?? "—",
                    item.AvgDifficulty === null || item.AvgDifficulty === undefined ? "—" : t(moduleDifficultyKey(averageLevel(item.AvgDifficulty))),
                    showingShort(showingOf(item)),
                ];
                return {content: <span className="event-board-order__task"><strong>{item.ExerciseName || t("manage.exercises.set")}</strong>
                    {facts.map((fact, i) => <span key={columns[i]} className={cn("event-board-order__fact ib-num", i === 3 && item.OpenMode === SHOWING.notChosen && "is-warn")}>
                        <span className="ib-sr">{columns[i]}: </span>{fact}</span>)}
                </span>};
            }} />
    </div>;
}
