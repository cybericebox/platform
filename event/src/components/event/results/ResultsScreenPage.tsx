"use client";

import { useT } from "@/i18n/useT"
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser} from "@/api/clientAuth";
import {ResultsBlock} from "../content/ResultsBlock";
import {EventLoading} from "../EventLoading";
import {useGuestEvent} from "../GuestShell";
import {NotFoundScreen} from "../NotFoundScreen";
import {useParticipantContext} from "../ParticipantShell";
import {SignInPrompt} from "../signin/SignInGate";
import {eventStarted} from "../useLiveSchedule";
import {useStaffAccess} from "../useStaffAccess";
import {mayViewResults} from "./resultsEntry";
import {useViewerAvailability} from "./useViewerAvailability";

// The built-in results page, /scoreboard: the address of the menu item and of the letter about the results. With the
// organizers' own results page it leads there. One who may not see the results gets the usual screens, no empty table.
export function ResultsScreenPage() {
    const t = useT()
    const router = useRouter();
    const event = useGuestEvent();
    const participant = useParticipantContext();
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const access = useStaffAccess(event?.EventID, !!user.data);
    const source = participant?.participantInfo ?? event;
    const viewer = useViewerAvailability(event?.EventID, source);
    const staff = access.staff && !viewer.preview;
    const own = !!source?.ResultsPageOwn;
    // The staff of an own page they cannot open as a visitor read the table in the panel.
    const target = !event || user.isPending || access.pending ? null
        : own && source?.ResultsPage ? `/${source.ResultsPage}`
            : own && staff ? "/manage/results" : null;

    useEffect(() => { if (target) router.replace(target); }, [router, target]);

    if (!event || user.isPending || access.pending || viewer.pending || target) return <EventLoading event={event} label={t("live.loading")} />;
    if (own || !mayViewResults(viewer.availability, {staff, started: eventStarted(event)})) {
        // Signing in may open them: an own page for participants, or results for participants only.
        if (!user.data && (own || viewer.availability === "participants_only")) return <SignInPrompt event={event} />;
        return <NotFoundScreen block title={t("content.results.closed")} body={t("results.page.unavailable")} />;
    }
    return <>
        <header className="ib-page-header"><h1 className="ib-page-header__title">{t("nav.results")}</h1></header>
        <ResultsBlock eventID={event.EventID} builtin />
    </>;
}
