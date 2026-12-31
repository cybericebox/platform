"use client";

import {safetyPollMs, useApplicationSignal} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {getJoinStatus} from "@/api/clientAuth";
import {ParticipationStatusEnum} from "@/types/event";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {JoinLink} from "@/components/event/join/JoinLink";
import {EmptyState} from "@/components/ui/EmptyState";
import {StateScene} from "@/components/event/challenges/StateScene";

// What an application says while it waits or after it was turned down; «view as» shows the same.
export function ApplicationState({status}: {status: number}) {
    const t = useT()
    return status === ParticipationStatusEnum.PendingParticipationStatus
        ? <StateScene kind="pending" title={t("states.pending.title")}><p className="event-scene__note">{t("states.pending.note")}</p></StateScene>
        : <EmptyState picture="list" message={t("shell.join.rejected")} />;
}

// A signed-in visitor who is not a participant of the event yet. Only one who may still apply gets
// “Join”; an application under review or a rejected one is named as it is, without a button
// that would lead back to the same answer.
export function NotParticipant({eventID, message, action}: {eventID: string; message: string; action: string}) {
    const t = useT()
    const signalled = useApplicationSignal(eventID);
    const status = useQuery({queryKey: ["event-join-status", eventID], queryFn: getJoinStatus, retry: false,
        // A pending application is decided while the page is open.
        refetchOnWindowFocus: true, refetchInterval: query => query.state.data === ParticipationStatusEnum.PendingParticipationStatus ? signalled ? safetyPollMs : 60_000 : false});
    if (status.isPending) return <EventLoading page label={t("participation.loading")} />;
    if (status.isError) return <EventLoadError message={t("join.loadFailed")} error={status.error} onRetry={() => void status.refetch()} />;
    if (status.data === ParticipationStatusEnum.PendingParticipationStatus || status.data === ParticipationStatusEnum.RejectedParticipationStatus) return <ApplicationState status={status.data} />;
    return <EmptyState picture="list" message={message} action={<JoinLink eventID={eventID}>{action}</JoinLink>} />;
}
