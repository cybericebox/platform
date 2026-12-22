"use client";

import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventExerciseAttachments, putEventExercisePlacement, type EventExerciseAttachment} from "@/api/manageChallenges";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {bigTaskOrder} from "./bigTaskOrderModel";
import {SortableList} from "./SortableList";

// The order of the big tasks, the one the participant list follows. A move shows at once; the writes go one after another.
export function BigTaskOrder() {
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const key = ["event-exercise-attachments", eventID];
    const attachments = useQuery({queryKey: key, queryFn: () => getEventExerciseAttachments(eventID), refetchOnWindowFocus: false});
    const queue = useRef<Promise<void>>(Promise.resolve());
    const failed = useRef(false);

    function reorder(ids: string[]) {
        const current = queryClient.getQueryData<EventExerciseAttachment[]>(key);
        if (!current || !canManage) return;
        const place = new Map(ids.map((id, index) => [id, index]));
        const changed = current.filter(item => place.has(item.ID) && (item.SortOrder ?? 0) !== place.get(item.ID));
        void queryClient.cancelQueries({queryKey: key});
        queryClient.setQueryData<EventExerciseAttachment[]>(key, current.map(item => place.has(item.ID) ? {...item, SortOrder: place.get(item.ID)} : item));
        queue.current = queue.current.then(async () => {
            // After a failure the order on screen is the server's again; what was queued on the lost one is not sent.
            if (failed.current) return;
            try {
                for (const item of changed) await putEventExercisePlacement(eventID, item, place.get(item.ID)!);
            } catch (failure) {
                failed.current = true;
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t("manage.boardView.orderFailed"));
            }
        }).then(() => { failed.current = false; });
    }

    if (attachments.isPending) return <EventLoading event={event} />;
    if (attachments.isError && !attachments.data) return <EventLoadError message={t("manage.exercises.loadFailed")} error={attachments.error} onRetry={() => void attachments.refetch()} />;
    const items = bigTaskOrder(attachments.data ?? []);
    return <section className="event-manage-section" aria-labelledby="big-task-order-title">
        <div className="event-manage-section__head"><h2 id="big-task-order-title">{t("manage.boardView.order")}</h2></div>
        {items.length === 0 ? <EmptyState message={t("manage.exercises.empty")} /> : <SortableList ariaLabel={t("manage.boardView.order")} items={items}
            itemID={item => item.ID} itemName={item => item.ExerciseName || t("manage.exercises.set")} disabled={!canManage} onReorder={reorder}
            renderItem={(item, index) => ({content: <span className="event-board-order__task"><span className="event-group-order__position">{index + 1}</span><strong>{item.ExerciseName || t("manage.exercises.set")}</strong></span>})} />}
    </section>;
}
