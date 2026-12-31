"use client";

import {GuestPages} from "@/utils/guestPages";
import type {NavigationPage} from "@/api/navigationPages";
import {SignedInHint} from "@/utils/signedInHint";
import {useParticipation} from "@/components/event/participation/participationRules";
import { useT } from "@/i18n/useT"
import {type ReactNode, useState, useSyncExternalStore} from "react";
import {EventErrorScreen} from "@/components/event/EventErrorScreen";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser, getJoinStatus, getOwnTeam} from "@/api/clientAuth";
import {isProfileStepRequired} from "@/api/apiErrors";
import {getParticipantEventInfo} from "@/api/participantEventInfo";
import {ParticipationStatusEnum} from "@/types/event";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {usePathname, useRouter} from "next/navigation";
import {GuestShell} from "./GuestShell";
import {demoParticipant} from "./demoParticipant";
import {ParticipantPreviewProvider, useParticipantPreview} from "./ParticipantPreview";
import {ManagerShell} from "./manage/ManagerShell";
import {ManagerBootstrap} from "./manage/ManagerBootstrap";
import {PrivateEventBootstrap} from "./PrivateEventBootstrap";
import {EventLoading} from "./EventLoading";
import {ParticipantFramePending} from "./ParticipantFramePending";
import {EventServiceStatusGate, APP_ROOT_ID} from "./EventServiceStatusGate";
import {OutageShell} from "./OutageShell";
import {reservedPageSlugs} from "./content/pageSlugs";
import {EventUnavailableScreen} from "./EventUnavailableScreen";
import {SignInGate} from "./signin/SignInGate";
import {ProfileStepScreen} from "./signin/ProfileStepScreen";
import {needsSession} from "@/utils/sessionRoutes";
import {isOrganiserPage} from "./useInnerPage";
import {commonPageSlug} from "@/utils/commonPagePath";
import {eventStarted, useLiveSchedule} from "./useLiveSchedule";
import {usePulseSignal} from "@/utils/usePulseSignal";
import {safetyPollMs, useApplicationSignal, useParticipantLive, useParticipantSignals} from "@/utils/participantSignals";
import {isEventGone, subscribeEventGone} from "@/utils/eventGone";
import {ManualDraftProvider} from "./manage/manualDraft";

type Props = {
    children: ReactNode;
    event: PublicEventInfo | null;
    privateEvent?: PublicEventInfo;
    unavailable: boolean;
    // The server read of the event failed with an error of our backend: the 500 page, not the outage overlay.
    failure?: {status: number; requestId?: string};
    // The «view as participant» cookie as the server read it: the first render already hides the staff UI.
    previewCookie?: string | null;
    // The sign-in hint cookie as the server read it: it grants nothing, it only picks the frame drawn while the person loads.
    signedIn?: boolean;
    // The pages of the top bar, read by the server for a visitor with no sign of a session.
    guestPages?: NavigationPage[];
    // The children are the global error screen: the frame stands around them, with no gate or loader in their place.
    crash?: boolean;
};

// The addresses only a participant reads: a signed-in person on one of them is most likely in the participant's frame.
const participantPaths = new Set(["/challenges", "/team", "/profile"]);

// The outage modal is mounted once over every shell state; the page stays underneath.
export function AppShell(props: Props) {
    // The event was deleted while the site was open: the same screen as for an event that never existed.
    const gone = useSyncExternalStore(subscribeEventGone, isEventGone, () => false);
    // The live screen retries its own loads and marks a lost connection itself: no outage cover over a projector.
    const live = usePathname() === "/live";
    // The live screen tells a missing or unpublished event itself, without the sign-in offer a projector cannot use.
    if (gone && !live) return <EventUnavailableScreen />;
    return <ParticipantPreviewProvider serverCookie={props.previewCookie ?? null}>
        <SignedInHint value={!!props.signedIn}><GuestPages value={props.guestPages}><div id={APP_ROOT_ID}><ShellContent {...props} /></div></GuestPages></SignedInHint>
        {!live && <EventServiceStatusGate serverUnavailable={props.unavailable} />}
    </ParticipantPreviewProvider>;
}

function ShellContent({children, event, privateEvent, unavailable, failure, signedIn = false, crash = false}: Props) {
    const t = useT()
    const preview = useParticipantPreview(event?.EventID ?? privateEvent?.EventID);
    const pathname = usePathname();
    const router = useRouter();
    const isManagement = pathname === "/manage" || pathname.startsWith("/manage/");
    const isLive = pathname === "/live";
    const slug = pathname.slice(1);
    // Pages a guest reads too: while the account loads they stay in the guest frame (navbar and footer
    // in place) instead of flashing the full-page loader. /join and /invite are guest pages for the same reason.
    const isContentPage = crash || pathname === "/" || pathname === "/join" || pathname === "/invite" || (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !reservedPageSlugs.has(slug));
    const currentUser = useQuery({
        queryKey: ["event-current-user"], queryFn: getCurrentUser,
        enabled: !!event && !unavailable && !isManagement && !isLive,
        retry: false, refetchInterval: false, refetchOnWindowFocus: false,
    });
    const joinStatus = useQuery({
        queryKey: ["event-join-status", event?.EventID], queryFn: getJoinStatus,
        enabled: !!currentUser.data && !!event && !unavailable && !isManagement && !isLive,
        retry: false, refetchInterval: false, refetchOnWindowFocus: false,
    });
    // The same answer as the status: asked beside it, so that no page asks for it a second time.
    useParticipation(event?.EventID, !!currentUser.data && !!event && !unavailable && !isManagement && !isLive);
    // The header pulse comes by the signals of the event for who is signed in (the organisers' panel has its own stream).
    usePulseSignal(event?.EventID, !preview.active && !!currentUser.data && !unavailable && !isManagement && !isLive);
    useApplicationSignal(event?.EventID, joinStatus.data === ParticipationStatusEnum.PendingParticipationStatus && !unavailable && !isManagement && !isLive);
    const approved = !!currentUser.data && joinStatus.data === ParticipationStatusEnum.ApprovedParticipationStatus;
    // What the participant's own pages show is read again when a signal says so.
    const participating = approved && !preview.active && !!event && !unavailable && !isManagement && !isLive;
    useParticipantSignals(event?.EventID, participating);
    const signalled = useParticipantLive(event?.EventID, participating);
    const participantInfo = useQuery({
        queryKey: ["event-participant-info", event?.EventID], queryFn: getParticipantEventInfo,
        enabled: approved && !!event && !unavailable && !isManagement && !isLive,
        retry: false, refetchInterval: false, refetchOnWindowFocus: false,
    });
    // A common page asks for its own revision (CommonPageWatcher), so a guest asks for the schedule only elsewhere.
    const liveEvent = useLiveSchedule(event, !unavailable && !isManagement && !isLive && !preview.active && (approved || commonPageSlug(pathname) === null), approved);
    const [spread] = useState(() => 0.8 + 0.4 * Math.random());
    const ownTeam = useQuery({
        queryKey: ["event-own-team", event?.EventID], queryFn: () => getOwnTeam(event!.EventID),
        enabled: approved && !!event && !unavailable && !isManagement && !isLive,
        // A started event forms its teams: ask again until this one is (a late-join team waits for its captain).
        retry: false, refetchOnWindowFocus: false,
        refetchInterval: query => liveEvent && eventStarted(liveEvent) && query.state.data && !query.state.data.Formed
            ? spread * (signalled ? safetyPollMs : Date.now() - Date.parse(liveEvent.StartTime) < 120_000 ? 5_000 : 30_000) : false,
    });

    const draftFrame = (content: ReactNode) => <ManualDraftProvider userID={preview.active ? `participant-preview:${currentUser.data?.ID ?? ""}` : currentUser.data?.ID ?? ""} eventID={event?.EventID ?? ""}>{content}</ManualDraftProvider>;

    // The live screen loads its own data in the browser and recovers by itself: a failed server
    // read of the event must not cover a projector that works.
    if (isLive) return crash ? <OutageShell>{children}</OutageShell> : children;
    if (failure) return <OutageShell><EventErrorScreen page body={t("error.load.body")} error={failure} onRetry={() => router.refresh()} /></OutageShell>;
    if (unavailable) {
        // The server-side event fetch failed: no event data, so the bare frame with the
        // platform crest stays under the outage modal until the event loads again.
        return <OutageShell manage={isManagement} />;
    }
    if (!event) {
        if (isManagement) return <ManagerBootstrap>{children}</ManagerBootstrap>;
        // Server reads are anonymous, so an unpublished event is absent here. Every other route
        // retries in the browser with the session; the bootstrap shows the one
        // «not found or no access» screen when the browser answer is no either.
        return <PrivateEventBootstrap initialEvent={privateEvent}
            open={known => <ShellContent event={known} unavailable={false} signedIn crash={crash}>{children}</ShellContent>}>{children}</PrivateEventBootstrap>;
    }
    // A session page of a visible event opened without a session goes to the sign-in at once.
    if (!crash && needsSession(pathname) && currentUser.isSuccess && !currentUser.data) return <SignInGate event={event} />;
    // Signed in with a code and not yet set up: nothing of the event opens before the step.
    if (!crash && isProfileStepRequired(currentUser.error)) return <ProfileStepScreen event={event} />;
    if (isManagement) return <ManagerShell event={event} fallback={crash ? <OutageShell manage event={event}>{children}</OutageShell> : undefined}>{children}</ManagerShell>;
    if (preview.active) {
        // The demonstration: the participant's own frame, at the step the person has reached.
        return draftFrame(<GuestShell event={liveEvent ?? event} authenticated={preview.state!.status !== 0} joinStatus={preview.state!.status} participant={demoParticipant(liveEvent ?? event, preview.state!, preview.config)}>{children}</GuestShell>);
    }
    // Public content is already in the server response. Keep it visible while
    // browser-only account and team requests finish.
    // With no sign of a session a public page is a guest's at once, in the first HTML; the answer of the session then
    // changes the frame only for who is signed in after all.
    const presumedGuest = !signedIn && currentUser.isPending && (isContentPage || pathname === "/scoreboard");
    const identityPending = !presumedGuest && (currentUser.isPending || (!!currentUser.data && joinStatus.isPending) || (approved && (participantInfo.isPending || ownTeam.isPending)));
    // A signed-in person reads an organisers' page inside the side menu, so until the person is known neither the
    // navbar nor the footer may show: the side frame waits where somebody is known to be signed in, a plain loader where
    // nothing is (the hint cookie needs the person's consent, and the session is out of the server's sight).
    const organiserPage = !crash && isOrganiserPage(pathname);
    if (identityPending && organiserPage && (signedIn || currentUser.data)) return <ParticipantFramePending event={liveEvent ?? event} />;
    if (isContentPage && (identityPending && organiserPage || !approved || participantInfo.isPending || ownTeam.isPending || currentUser.isError || joinStatus.isError || participantInfo.isLoadingError || ownTeam.isLoadingError)) {
        const page = draftFrame(<GuestShell event={liveEvent ?? event} authenticated={!!currentUser.data} joinStatus={joinStatus.data} pending={identityPending}>{children}</GuestShell>);
        if (!organiserPage) return page;
        // The organisers' text stands in the server's markup for guests and search engines, covered until the person
        // is known: a participant reads it inside the side menu. The box stays, so an uncovered guest redraws nothing.
        return <>
            {identityPending && <EventLoading event={event} full label={t("shell.loadingEventFull")} />}
            <div className="event-identity" hidden={identityPending}>{page}</div>
        </>;
    }
    if (identityPending) {
        if (signedIn && ((participantPaths.has(pathname) || pathname.startsWith("/challenges/")) || isOrganiserPage(pathname))) return <ParticipantFramePending event={liveEvent ?? event} />;
        return <EventLoading event={event} full label={t("shell.loadingEventFull")} />;
    }
    if (currentUser.isError || joinStatus.isError || (approved && (participantInfo.isLoadingError || ownTeam.isLoadingError))) {
        return <GuestShell event={liveEvent ?? event} authenticated={!!currentUser.data}><EventErrorScreen page title={t("shell.accessFailed.title")} body={t("shell.accessFailed.body")} error={currentUser.error ?? joinStatus.error ?? participantInfo.error ?? ownTeam.error} onRetry={() => void (currentUser.isError ? currentUser.refetch() : joinStatus.isError ? joinStatus.refetch() : participantInfo.isLoadingError ? participantInfo.refetch() : ownTeam.refetch())} /></GuestShell>;
    }
    const authenticated = !!currentUser.data;
    if (approved && participantInfo.data?.EventID !== event.EventID) {
        return <GuestShell event={liveEvent ?? event} authenticated={authenticated}><EventErrorScreen title={t("shell.eventFailed")} onRetry={() => void participantInfo.refetch()} page /></GuestShell>;
    }
    const shown = liveEvent ?? event;
    return draftFrame(<GuestShell event={shown} authenticated={authenticated} joinStatus={joinStatus.data}
        participant={approved && participantInfo.data ? {event: shown, participantInfo: participantInfo.data, ownTeam: ownTeam.data ?? null} : null}>{children}</GuestShell>);
}
