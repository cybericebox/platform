"use client";

import {savedToast} from "@/components/ui/feedback";
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {useT} from "@/i18n/useT";
import {getEventExerciseOrder, putEventExerciseOrder, type EventExerciseOrder} from "@/api/manageChallenges";
import {ManageApiError} from "@/api/manage";
import {toastFailure} from "@/components/ui/toastApiError";
import {bigTaskOrder} from "./bigTaskOrderModel";
import {exerciseListKey} from "./useBoardSets";

// The one order of the modules of the event, changed on «Порядок і вигляд» and on the task page alike. A move shows at
// once; the writes go one after another, each with the version the one before it got.
export function useModuleOrder(eventID: string, canManage: boolean, {enabled = true, every}: {enabled?: boolean; every?: number} = {}) {
    const t = useT()
    const queryClient = useQueryClient();
    const key = [...exerciseListKey(eventID), "order"];
    const writing = useRef(0);
    const query = useQuery({queryKey: key, queryFn: () => getEventExerciseOrder(eventID), enabled, refetchOnWindowFocus: false, refetchInterval: every ? () => writing.current ? false : every : false});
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
        writing.current += 1;
        queue.current = queue.current.then(async () => {
            if (mine !== generation.current) return;
            try {
                const version = await putEventExerciseOrder(eventID, ids, queryClient.getQueryData<EventExerciseOrder>(key)?.Version ?? "");
                queryClient.setQueryData<EventExerciseOrder>(key, latest => latest && {...latest, Version: version});
                // The other pages read the same list without the version.
                void queryClient.invalidateQueries({queryKey: exerciseListKey(eventID), exact: true});
                savedToast(t, "saved.moduleOrder");
            } catch (failure) {
                generation.current++;
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                const changed = failure instanceof ManageApiError && failure.status === 409;
                toastFailure(failure, t(changed ? "manage.boardView.orderChanged" : "manage.boardView.orderFailed"));
            }
        }).finally(() => { writing.current -= 1; });
    }

    return {query, items: bigTaskOrder(query.data?.Items ?? []), reorder};
}
