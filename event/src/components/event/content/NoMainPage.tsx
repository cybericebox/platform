"use client";

import {safetyPollMs, useApplicationSignal} from "@/utils/participantSignals";
import {useEffect} from "react";
import Link from "next/link";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser, getInvitationInfo, getJoinStatus} from "@/api/clientAuth";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {ParticipationStatusEnum} from "@/types/event";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {signInHref} from "@/utils/signInRedirect";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {useNow} from "../participation/useNow";
import {EventLoading} from "../EventLoading";
import {EventLoadError} from "../EventLoadError";
import {JoinPreview} from "../join/JoinPreview";
import {ParticipantToTasks} from "./ParticipantToTasks";
import {leaveTo} from "./leaveTo";

// The organizers have no main page: opening the site leads inside at once. A guest signs in and comes back; a participant
// goes to the tasks; anyone else to the join page, or reads in one line why there is no way in. It acts on “/” only: the
// join and invitation pages draw the main page behind them.
export function NoMainPage({event}: {event: PublicEventInfo}) {
    const atRoot = usePathname() === "/";
    const preview = useParticipantPreview(event.EventID);
    if (!atRoot) return null;
    return <ParticipantToTasks eventID={event.EventID}>{preview.active ? <GuestPreview event={event} /> : <Entry event={event} />}</ParticipantToTasks>;
}

// The top line of the preview says that a guest signs in first; the window below is the join page itself.
function GuestPreview({event}: {event: PublicEventInfo}) {
    const preview = useParticipantPreview(event.EventID);
    const told = !!preview.state?.signIn;
    const update = preview.update;
    useEffect(() => { if (!told) update({signIn: true}); }, [told, update]);
    return <JoinPreview event={event} />;
}

function Entry({event}: {event: PublicEventInfo}) {
    const t = useT()
    const router = useRouter();
    const now = useNow();
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    // A pending application is decided while the page is open.
    const signalled = useApplicationSignal(event.EventID);
    const join = useQuery({queryKey: ["event-join-status", event.EventID], queryFn: getJoinStatus, enabled: !!user.data, retry: false, refetchOnWindowFocus: true,
        refetchInterval: query => query.state.data === ParticipationStatusEnum.PendingParticipationStatus ? signalled ? safetyPollMs : 60_000 : false});
    const pending = join.data === ParticipationStatusEnum.PendingParticipationStatus;
    const invitation = useQuery({queryKey: ["event-invitation-status", event.EventID], queryFn: getInvitationInfo, enabled: pending, retry: false});
    const guest = user.data === null;
    const outside = join.data === ParticipationStatusEnum.NoParticipationStatus;
    const finished = !!event.FinishTime && Date.parse(event.FinishTime) <= now;
    const closed = event.Registration === 0;
    // Back from the join page the person closed: no sending there again.
    const stayed = useSearchParams()?.get("from") === "join";
    const invited = pending && invitation.data?.Invited === true;
    const target = invited ? "/invite"
        : outside && finished && event.CanViewResults ? "/scoreboard"
        : outside && !finished && !closed && !stayed ? "/join" : "";

    useEffect(() => { if (guest) leaveTo(signInHref(event.EventID, window.location.href)); }, [guest, event.EventID]);
    useEffect(() => { if (target) router.replace(target); }, [target, router]);

    if (user.isError || join.isError) return <EventLoadError message={t("content.landing.failed")} error={user.error ?? join.error} onRetry={() => void (user.isError ? user.refetch() : join.refetch())} />;
    if (guest || target || join.data === undefined || join.data === ParticipationStatusEnum.ApprovedParticipationStatus || pending && invitation.isPending) return <EventLoading full label={t("shell.loadingEventFull")} />;
    const line = pending ? "content.noMain.pending"
        : join.data === ParticipationStatusEnum.RejectedParticipationStatus ? "content.noMain.rejected"
        : finished ? "content.noMain.finished"
        : closed ? "content.noMain.closed" : "";
    const date = new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"});
    const start = Date.parse(event.StartTime), end = event.FinishTime ? Date.parse(event.FinishTime) : Number.NaN;
    // An event with no end that has begun has no date to speak of.
    const when = !Number.isFinite(start) || !Number.isFinite(end) && start <= now ? "" : Number.isFinite(end) ? date.formatRange(start, end) : date.format(start);
    return <div className="event-no-main">
        <h1>{event.Name}</h1>
        <p className="event-no-main__facts">{when && <span>{when}</span>}{event.Participation !== null && <span>{t(event.Participation === 1 ? "content.noMain.teams" : "content.noMain.solo")}</span>}</p>
        {line ? <p>{t(line)}</p> : <Link className="ib-btn ib-btn--primary" href="/join">{t("content.landing.join")}</Link>}
    </div>;
}
