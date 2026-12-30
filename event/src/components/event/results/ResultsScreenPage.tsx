"use client";

import { useT } from "@/i18n/useT"
import {useEffect} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser} from "@/api/clientAuth";
import {ResultsBlock} from "../content/ResultsBlock";
import {EventLoading} from "../EventLoading";
import {PageHeader} from "@/host/components/ui/page-header";
import {useGuestEvent} from "../GuestShell";
import {ErrorPage} from "../ErrorPage";
import {useParticipantContext} from "../ParticipantShell";
import {SignInPrompt} from "../signin/SignInGate";
import {eventStarted} from "../useLiveSchedule";
import {useInsideFrame} from "../insideFrame";
import {useStaffAccess} from "../useStaffAccess";
import {mayViewResults} from "./resultsEntry";
import {useViewerAvailability} from "./useViewerAvailability";

// The built-in results page, /scoreboard: the address of the menu item and of the letter about the results. With the
// organizers' own results page it leads there. One who may not see the results gets the usual screens, no empty table.
export function ResultsScreenPage() {
    const t = useT()
    const router = useRouter();
    const inside = useInsideFrame() === "site";
    const event = useGuestEvent();
    const participant = useParticipantContext();
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const access = useStaffAccess(event?.EventID, !!user.data);
    const source = participant?.participantInfo ?? event;
    const viewer = useViewerAvailability(event?.EventID, source);
    const staff = access.staff && !viewer.preview;
    const own = !!source?.ResultsPageOwn;
    // The staff of an own page they cannot open as a visitor read the table in the panel.
    // The demonstration stays on the built-in page: an own page reads the real table.
    const target = !event || user.isPending || access.pending || viewer.preview ? null
        : own && source?.ResultsPage ? `/${source.ResultsPage}`
            : own && staff ? "/manage/results/table" : null;

    useEffect(() => { if (target) router.replace(target); }, [router, target]);

    if (!event || user.isPending || access.pending || viewer.pending || target) return <EventLoading event={event} label={t("live.loading")} />;
    if (own && !viewer.preview || !mayViewResults(viewer.availability, {staff, started: viewer.preview || eventStarted(event)})) {
        // Signing in may open them: an own page for participants, or results for participants only.
        if (!user.data && (own || viewer.availability === "participants_only")) return <SignInPrompt event={event} />;
        return <ErrorPage mode="block" code={403} title={t("content.results.closed")} text={t("results.page.unavailable")}>
            <Link className="ib-btn ib-btn--primary" href={inside ? "/challenges" : "/"}>{t(inside ? "content.page.openTasks" : "error.goHome")}</Link>
        </ErrorPage>;
    }
    return <>
        <ResultsBlock eventID={event.EventID} builtin head={mark => <>
            <div className="event-results-head"><PageHeader title={t("nav.results")} onTitleLine="always" /></div>
            {mark}
            {/* The staff read the table always; who else does is chosen in «Видимість». */}
            {staff && viewer.availability === "hidden" && <p className="event-mark">{t("results.page.hidden")} <Link href="/manage/results/visibility">{t("results.page.visibility")}</Link></p>}
        </>} />
    </>;
}
