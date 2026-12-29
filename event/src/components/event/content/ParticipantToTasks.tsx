"use client";

import {useSignedInHint} from "@/utils/signedInHint";
import {useEffect, type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser, getJoinStatus} from "@/api/clientAuth";
import {useT} from "@/i18n/useT";
import {useGuestView} from "@/utils/useGuestView";
import {ParticipationStatusEnum} from "@/types/event";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {useStaffAccess} from "@/components/event/useStaffAccess";
import {useGuestEvent} from "@/components/event/GuestShell";
import {useNow} from "@/components/event/participation/useNow";
import {EventLoading} from "../EventLoading";

// The main page is for those who do not take part yet. A participant has nothing to do there: straight to the tasks
// (before the start: the countdown), without a team to the team page, after the finish to the results. The staff go
// the same way; they read this page through «view as a guest».
export function ParticipantToTasks({eventID, children}: {eventID: string; children: ReactNode}) {
    const t = useT()
    const router = useRouter();
    const preview = useParticipantPreview(eventID);
    const hinted = useSignedInHint();
    const guestView = useGuestView();
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const join = useQuery({queryKey: ["event-join-status", eventID], queryFn: getJoinStatus, enabled: !!user.data && !preview.active, retry: false, refetchOnWindowFocus: false});
    const event = useGuestEvent();
    const now = useNow();
    const own = useParticipantContext();
    const staff = useStaffAccess(eventID, !!user.data && !preview.active);
    const approved = preview.active ? preview.state!.status === ParticipationStatusEnum.ApprovedParticipationStatus
        : !!user.data && join.data === ParticipationStatusEnum.ApprovedParticipationStatus;
    const participant = !guestView && (approved || !preview.active && staff.staff);
    // Where the person has something to do now.
    const teamMode = event?.Participation === 1;
    const noTeam = teamMode && (preview.active ? !preview.state!.team : !!own && !own.ownTeam);
    const over = !!event?.FinishTime && Date.parse(event.FinishTime) <= now;
    const target = over && event?.CanViewResults ? "/scoreboard" : noTeam ? "/team" : "/challenges";
    // Someone who has just registered on this page stays: the registration tells them what to do next.
    const known = !!user.data && !preview.active && !guestView;
    useEffect(() => { if (participant) router.replace(target); }, [participant, target, router]);
    // Somebody signed in may be on the way to the tasks: the main page is not drawn before that is known.
    const unknown = hinted && user.isPending && !preview.active && !guestView;
    if (participant || unknown || known && (join.isPending || staff.pending)) return <EventLoading full label={t("shell.loadingEventFull")} />;
    return <>{children}</>;
}
