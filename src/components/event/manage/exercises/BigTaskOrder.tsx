"use client";

import { useT } from "@/i18n/useT"
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {getEventExerciseOrder, putEventExerciseOrder, type EventExerciseOrder} from "@/api/manageChallenges";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {toastFailure} from "@/components/ui/toastApiError";
import {bigTaskOrder} from "./bigTaskOrderModel";
import {SortableList} from "./SortableList";
import {exerciseListKey} from "./useBoardSets";

// The order of the big tasks, the one the participant list follows. A move shows at once; the writes go one after another,
// each with the version the one before it got.
export function BigTaskOrder() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const key = [...exerciseListKey(eventID), "order"];
    const attachments = useQuery({queryKey: key, queryFn: () => getEventExerciseOrder(eventID), refetchOnWindowFocus: false});
    const queue = useRef<Promise<void>>(Promise.resolve());
    // Grows with every failure: what was queued on the order that was lost is not sent.
    const generation = useRef(0);

    function reorder(ids: string[]) {
        const current = queryClient.getQueryData<EventExerciseOrder>(key);
        if (!current || !canManage) return;
        const place = new Map(ids.map((id, index) => [id, index]));
        const mine = generation.current;
        void queryClient.cancelQueries({queryKey: key});
        queryClient.setQueryData<EventExerciseOrder>(key, {...current, Items: current.Items.map(item => place.has(item.ID) ? {...item, SortOrder: place.get(item.ID)} : item)});
        queue.current = queue.current.then(async () => {
            if (mine !== generation.current) return;
            try {
                const version = await putEventExerciseOrder(eventID, ids, queryClient.getQueryData<EventExerciseOrder>(key)?.Version ?? "");
                queryClient.setQueryData<EventExerciseOrder>(key, latest => latest && {...latest, Version: version});
                // The other pages read the same list without the version.
                void queryClient.invalidateQueries({queryKey: exerciseListKey(eventID), exact: true});
            } catch (failure) {
                generation.current++;
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                const changed = failure instanceof ManageApiError && failure.status === 409;
                toastFailure(failure, t(changed ? "manage.boardView.orderChanged" : "manage.boardView.orderFailed"));
            }
        });
    }

    if (attachments.isPending) return <EventLoading event={event} />;
    if (attachments.isError && !attachments.data) return <EventLoadError message={t("manage.exercises.loadFailed")} error={attachments.error} onRetry={() => void attachments.refetch()} />;
    const items = bigTaskOrder(attachments.data?.Items ?? []);
    return <section className="event-manage-section" aria-labelledby="big-task-order-title">
        <div className="event-manage-section__head"><h2 id="big-task-order-title">{t("manage.boardView.order")}</h2></div>
        {items.length === 0 ? <EmptyState picture="list" message={t("manage.exercises.empty")} /> : <SortableList ariaLabel={t("manage.boardView.order")} items={items}
            itemID={item => item.ID} itemName={item => item.ExerciseName || t("manage.exercises.set")} disabled={!canManage} onReorder={reorder}
            renderItem={(item, index) => ({content: <span className="event-board-order__task"><span className="event-group-order__position">{index + 1}</span><strong>{item.ExerciseName || t("manage.exercises.set")}</strong></span>})} />}
    </section>;
}
