"use client";

import {useQuery} from "@tanstack/react-query";
import {getManageAccess} from "@/api/manage";
import {getCurrentUser, getJoinStatus, getParticipation} from "@/api/clientAuth";
import {getParticipantEventInfo} from "@/api/participantEventInfo";
import {ParticipationStatusEnum} from "@/types/event";

// Whether the signed-in viewer manages the event. A participant with an ordinary account cannot, so the manage API is
// not asked for them at all, unless the site says they are here as staff, playing in the organisers' team. Somebody
// signed in who has not joined is asked for only when the event says they hold a right of it. Shares its
// query keys with the shell and the navbar.
export function useManageAccess(eventID: string | undefined, enabled = true) {
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false, enabled});
    const join = useQuery({queryKey: ["event-join-status", eventID], queryFn: () => getJoinStatus(), retry: false, refetchOnWindowFocus: false, enabled: enabled && !!eventID && !!user.data});
    const asked = enabled && !!eventID && !!user.data;
    const ordinary = user.data?.Role === "user" && join.data === ParticipationStatusEnum.ApprovedParticipationStatus;
    const info = useQuery({queryKey: ["event-participant-info", eventID], queryFn: getParticipantEventInfo, retry: false, refetchOnWindowFocus: false, enabled: asked && ordinary});
    const applicant = user.data?.Role === "user" && (join.data === ParticipationStatusEnum.PendingParticipationStatus || join.data === ParticipationStatusEnum.RejectedParticipationStatus);
    const outsider = user.data?.Role === "user" && join.data === ParticipationStatusEnum.NoParticipationStatus;
    const participation = useQuery({queryKey: ["event-participation", eventID], queryFn: () => getParticipation(), retry: false, refetchOnWindowFocus: false, enabled: asked && outsider});
    const stranger = outsider && participation.data?.Manager === false;
    const mayManage = asked && !join.isPending && !applicant && !(outsider && (participation.isPending || stranger)) && (!ordinary || !!info.data?.Staff);
    const access = useQuery({
        queryKey: ["event-management-access", eventID], queryFn: () => getManageAccess(eventID!),
        enabled: mayManage, retry: false, refetchOnWindowFocus: false,
    });
    const pending = enabled && user.isPending || asked && access.data === undefined && (join.isPending || ordinary && info.isLoading || outsider && participation.isLoading || mayManage && access.isPending);
    // Known without asking the manage API: signed in as a participant who is not on the staff, or not signed in.
    const denied = asked && (applicant || stranger || ordinary && !!info.data && !info.data.Staff);
    const signedOut = enabled && user.data === null;
    return {data: access.data, pending, denied, signedOut, mayManage};
}
