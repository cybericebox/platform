"use client";

import {useSignedInHint} from "@/utils/signedInHint";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser, getJoinStatus} from "@/api/clientAuth";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useT} from "@/i18n/useT";
import {registrationWindowOpen} from "./content/ActionBlock";
import {useParticipantPreview} from "./ParticipantPreview";
import {useNow} from "./participation/useNow";
import {useStaffAccess} from "./useStaffAccess";

// The join button of the top bar: for a guest or a signed-in visitor without an application. Participants and the staff
// have nothing to join, and an application waiting for the organizers is said on the page.
export function NavJoin({event}: {event: PublicEventInfo}) {
    const t = useT()
    const now = useNow();
    const preview = useParticipantPreview(event.EventID);
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const hinted = useSignedInHint();
    const signedIn = !!user.data && !preview.active;
    const join = useQuery({queryKey: ["event-join-status", event.EventID], queryFn: getJoinStatus, enabled: signedIn, retry: false, refetchOnWindowFocus: false});
    const staff = useStaffAccess(event.EventID, signedIn);
    if (!preview.active && (user.isPending && hinted || signedIn && (join.isPending || staff.pending || staff.staff))) return null;
    const status = preview.active ? preview.state!.status : signedIn ? join.data : 0;
    if (status !== 0 || !preview.active && !registrationWindowOpen(event.RegistrationOpen ?? event.Registration !== 0, "", event.StartTime, event.FinishTime ?? "", now)) return null;
    return <Link className="ib-btn ib-btn--sm ib-btn--primary event-navbar__enter" href="/join">{t("content.landing.join")}</Link>;
}
