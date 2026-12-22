"use client";

import {useQuery} from "@tanstack/react-query";
import {getManageAccess} from "@/api/manage";
import {getCurrentUser, getJoinStatus} from "@/api/clientAuth";
import {ParticipationStatusEnum} from "@/types/event";

// Whether the signed-in viewer manages the event. A participant with an ordinary account cannot (event staff do not
// compete), so the manage API is not asked for them at all. Shares its query keys with the shell and the navbar.
export function useManageAccess(eventID: string | undefined, enabled = true) {
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false, enabled});
    const join = useQuery({queryKey: ["event-join-status", eventID], queryFn: () => getJoinStatus(), retry: false, refetchOnWindowFocus: false, enabled: enabled && !!eventID && !!user.data});
    const asked = enabled && !!eventID && !!user.data;
    const mayManage = asked && !join.isPending && !(user.data?.Role === "user" && join.data === ParticipationStatusEnum.ApprovedParticipationStatus);
    const access = useQuery({
        queryKey: ["event-management-access", eventID], queryFn: () => getManageAccess(eventID!),
        enabled: mayManage, retry: false, refetchOnWindowFocus: false,
    });
    const pending = enabled && user.isPending || asked && access.data === undefined && (join.isPending || mayManage && access.isPending);
    return {data: access.data, pending};
}
