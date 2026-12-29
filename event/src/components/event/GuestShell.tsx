"use client";

import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {createContext, useContext, type ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useT} from "@/i18n/useT";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {ParticipationStatusEnum} from "@/types/event";
import {ParticipantContext, type ParticipantContextValue} from "./ParticipantShell";
import {EventVpnProvider} from "./vpn/EventVpn";
import {MissingFieldsNotice} from "./MissingFieldsNotice";
import {useParticipantPreview} from "./ParticipantPreview";
import {EventNavbar} from "./EventNavigation";
import {SiteBannerBar} from "./SiteBanners";
import {RequirementPresentations} from "./forms/RequirementPresentations";
import {EventFooter} from "./EventFooter";
import {SkipLink} from "@/components/ui/SkipLink";
import {ParticipantFrame} from "./ParticipantTower";
import {useInnerPage} from "./useInnerPage";
import {useGuestView} from "@/utils/useGuestView";
import {InFrame} from "./content/PageColumn";
import {useStaffAccess} from "./useStaffAccess";
import {ParticipantFramePending} from "./ParticipantFramePending";

const GuestEventContext = createContext<PublicEventInfo | null>(null);
export const useGuestEvent = () => useContext(GuestEventContext);

export function GuestShell({event, authenticated: signedIn, pending = false, staffOnly = false, children, participant: taking = null}: {
    event: PublicEventInfo;
    authenticated: boolean;
    joinStatus?: number;
    pending?: boolean;
    // The site is not open yet and only the event's staff see it.
    staffOnly?: boolean;
    children: ReactNode;
    participant?: ParticipantContextValue | null;
}) {
    const preview = useParticipantPreview(event.EventID);
    const guestView = useGuestView();
    const authenticated = signedIn && !guestView;
    const participant = guestView ? null : taking;
    const pathname = usePathname();
    const t = useT()
    const approved = !!participant || preview.active && preview.state!.status === ParticipationStatusEnum.ApprovedParticipationStatus;
    // Test tasks can run independently of the simulated registration/team and the event's infrastructure setting.
    // The navbar and task dialog share this provider; the board supplies the actual VPN availability.
    const vpnEnabled = preview.active
        ? !!preview.state?.tasks || approved && (event.Participation !== 1 || !!preview.state?.team?.Formed)
        : !!participant?.participantInfo.HasInfrastructureChallenges && !!participant.ownTeam && participant.ownTeam.Admitted !== false;
    // The frame goes by the person, not by the page: a participant and an organiser are inside, with the side menu, on
    // every page; everybody else is outside, under the top bar. While an organiser's access is read, a working page
    // already waits in the side frame.
    const inner = useInnerPage(authenticated);
    const access = useStaffAccess(event.EventID, authenticated && !participant);
    const staffFrame = !participant && authenticated && access.staff;
    if (!participant && authenticated && inner && !preview.active && access.pending) return <ParticipantFramePending event={event} />;
    if (preview.active ? participant : participant || staffFrame) return <GuestEventContext.Provider value={event}><ParticipantContext.Provider value={participant}><EventVpnProvider eventID={event.EventID} eventTag={event.Tag} enabled={vpnEnabled}><div className="event-participant-frame">
        <SkipLink />
        <SiteBannerBar eventID={event.EventID} />
        {!preview.active && <RequirementPresentations event={event} />}
        <ParticipantFrame event={event} participant={participant}>
            <div className="event-page-content">{participant && !preview.active && <MissingFieldsNotice eventID={event.EventID} ownTeam={participant.ownTeam} />}<InFrame>{children}</InFrame></div>
        </ParticipantFrame>
    </div></EventVpnProvider></ParticipantContext.Provider></GuestEventContext.Provider>;
    return <GuestEventContext.Provider value={event}><ParticipantContext.Provider value={participant}><EventVpnProvider eventID={event.EventID} eventTag={event.Tag} moderators={preview.active} enabled={vpnEnabled}><div className="event-guest-shell">
        <SkipLink />
        <SiteBannerBar eventID={event.EventID} />
        <EventNavbar event={event} authenticated={authenticated} approved={approved} pending={pending} />
        <main id="main" tabIndex={-1} className="event-guest-main"><div className="event-page-content">{participant && <MissingFieldsNotice eventID={event.EventID} ownTeam={participant.ownTeam} />}{children}</div></main>
        <EventFooter signature={event.FooterSignature} eventName={event.Name} showTheme={!authenticated && !pending} />
        {/* A page without the menu says it in the corner, and leads to where it is edited. */}
        {staffOnly && <HoverTooltip className="event-private-pill" text={t(pathname === "/" ? "shell.preview.editLanding" : "shell.preview.manage")}><Link href={pathname === "/" ? "/manage/content/landing" : "/manage"}>{t("shell.preview.staffOnly")}</Link></HoverTooltip>}
    </div></EventVpnProvider></ParticipantContext.Provider></GuestEventContext.Provider>;
}
