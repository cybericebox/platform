"use client";

import {useEffect} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useT} from "@/i18n/useT"
import {useGuestEvent} from "@/components/event/GuestShell";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {useStaffAccess} from "@/components/event/useStaffAccess";
import {EventLoading} from "@/components/event/EventLoading";
import {PageHeader} from "@/host/components/ui/page-header";
import {TeamNotice} from "@/components/event/fairplay/TeamNotice";
import {useParticipantPreview} from "../ParticipantPreview";
import {EmptyState} from "@/components/ui/EmptyState";
import {NotParticipant} from "./NotParticipant";
import {ProfileTab} from "./ProfileTab";
import {SampleParticipation} from "./SampleParticipation";
import {TeamTab} from "./TeamPage";
import type {ParticipationSection} from "./participationModel";
import {useLinkCode} from "./participationParts";
import {useNow} from "./useNow";
import {useParticipationStats} from "./useParticipationStats";

// The participant's own two pages: «Команда» (team events) and «Мій профіль».
export function ParticipationPage({section}: {section: ParticipationSection}) {
    const t = useT()
    const router = useRouter();
    const access = useParticipantContext();
    const guest = useGuestEvent();
    const staff = useStaffAccess(guest?.EventID);
    const linkCode = useLinkCode();
    const now = useNow();
    const event = access?.event ?? guest;
    const simulation = useParticipantPreview(event?.EventID);
    const teamMode = event?.Participation === 1;
    const info = access?.participantInfo;
    const team = access?.ownTeam ?? null;
    const previewing = !access && staff.staff;
    const previewStats = useParticipationStats(event?.EventID, {preview: previewing, enabled: previewing});
    // There is no team page where everyone takes part alone (the sample of the staff keeps it).
    const noTeamPage = section === "team" && !!event && !teamMode && !previewing && !staff.pending;
    useEffect(() => {if (noTeamPage) router.replace("/profile");}, [noTeamPage, router]);
    // «Моя участь»: where people play in teams, «Команда» and «Я» are its two tabs; alone there is only the own page.
    const tabs = teamMode && <nav className="ib-tabs event-pp-tabs" role="tablist" aria-label={t("participation.my.title")}>
        {([["team", "/team", "participation.my.team"], ["profile", "/profile", "participation.my.me"]] as const).map(([key, href, label]) => <Link key={key} href={href} role="tab" aria-selected={section === key}>{t(label)}</Link>)}
    </nav>;
    const heading = <><PageHeader title={t("participation.my.title")} onTitleLine="always" />{tabs}</>;
    if (!event || noTeamPage) return <EventLoading page label={t("participation.loading")} />;
    // The demonstration has the very page of a participant; before its registration there is nothing of one's own.
    if (simulation.active && simulation.state!.status !== 2) return <div className="event-participation">{heading}<EmptyState picture="list" message={t("participation.unavailable")} action={<Link className="ib-btn ib-btn--primary" href="/join">{t("shell.join.action")}</Link>} /></div>;
    if (!access && !previewing) {
        if (staff.pending) return <EventLoading page label={t("participation.loading")} />;
        return <div className="event-participation">
            {heading}
            <NotParticipant eventID={event.EventID} message={linkCode ? t("participation.team.linkRegister") : t("participation.unavailable")} action={linkCode ? t("shell.join.action") : t("participation.noTeam.join")} />
        </div>;
    }
    // Staff outside the moderators team have nothing of their own here: the page shows a sample, never a refusal.
    if (previewing && (previewStats.unavailable || previewStats.notMember)) return <div className="event-participation">{heading}<SampleParticipation event={event} section={section} /></div>;
    if (access && !info) return <EventLoading page label={t("participation.loading")} />;
    const finished = !!event.FinishTime && Date.parse(event.FinishTime) <= now;
    return <div className="event-participation">
        {heading}
        {access && team?.Notice && <div className="ib-banner-stack event-participation__banners"><TeamNotice notice={team.Notice} /></div>}
        {section === "team" ? <TeamTab /> : <ProfileTab event={event} info={info ?? null} team={team} finished={finished} preview={previewing} now={now} onOpenTeam={() => router.push("/team")} />}    </div>;
}
