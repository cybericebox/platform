"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useQuery} from "@tanstack/react-query";
import {getModeratorResults} from "@/api/manageResults";
import {getManageParticipants, type ManageParticipant} from "@/api/manageParticipants";
import {getEventBoardChallenges, getEventExerciseAttachments} from "@/api/manageChallenges";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {useManager} from "./ManagerShell";
import type {FilterSpec} from "./tableFilterModel";
import {t} from "@/i18n/t";
import "./journal.css";

// Shared by the “Attempts log” views (attempts and hints).

const all = "all";

// Times are shown in the viewer's own time zone; the table header names it.
export const journalTime = () => new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit"});

// Challenge filter options: every active board challenge of the event.
async function listChallengeOptions(eventID: string) {
    const attachments = (await getEventExerciseAttachments(eventID)).filter(item => !item.SupersededAt);
    const boards = await Promise.all(attachments.map(item => getEventBoardChallenges(eventID, item.ID)));
    return boards.flat().sort((a, b) => a.Order - b.Order).map(item => ({value: item.ID, label: item.Snapshot.name || t("manage.attempts.challenge")}));
}

// Every member, page by page: a filter must not offer only the first page of them.
async function listParticipants(eventID: string): Promise<ManageParticipant[]> {
    const items: ManageParticipant[] = [];
    let cursor: string | null = null;
    do {
        const page = await getManageParticipants(eventID, {kind: "participants"}, cursor, 100);
        items.push(...page.Items);
        cursor = page.NextCursor ?? null;
    } while (cursor);
    return items;
}

// Filter options shared by both journal views: teams (or solo participants),
// team members and tasks.
export function useJournalOptions() {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const teams = useQuery({queryKey: ["event-management-moderator-results", eventID], queryFn: () => getModeratorResults(eventID), refetchOnWindowFocus: false});
    const participants = useQuery({queryKey: ["event-manage-attempt-participants", eventID], queryFn: () => listParticipants(eventID), enabled: teamMode, refetchOnWindowFocus: false});
    const challenges = useQuery({queryKey: ["event-manage-attempt-challenges", eventID], queryFn: () => listChallengeOptions(eventID), refetchOnWindowFocus: false});
    return {
        teams: [{value: all, label: teamMode ? t("manage.attempts.filter.allTeams") : t("manage.attempts.filter.allParticipants")}, ...(teams.data?.Teams ?? []).map(team => ({value: team.TeamID, label: team.RealName && team.RealName !== team.Name ? t("manage.attempts.teamWithRealName", {name: team.Name, realName: team.RealName}) : team.Name}))],
        participants: [{value: all, label: t("manage.attempts.filter.allParticipants")}, ...(participants.data ?? []).map(item => ({value: item.UserID, label: item.Name || item.Email || t("manage.participants.fallbackName", {id: item.UserID.slice(0, 8)})}))],
        challenges: [{value: all, label: t("manage.attempts.filter.allChallenges")}, ...(challenges.data ?? [])],
    };
}

// Period bounds of a journal toolbar: the date-time picker in local time.
export function PeriodFilters({from, to, onChange}: {from: string; to: string; onChange: (patch: {from?: string; to?: string}) => void}) {
    const t = useT()
    return <>
        <div className="event-journal__period"><span>{t("manage.attempts.filter.from")}</span><EventDateTimePicker ariaLabel={t("manage.attempts.filter.from")} value={from} placeholder={t("manage.attempts.filter.anyTime")} allowClear onChange={value => onChange({from: value})} /></div>
        <div className="event-journal__period"><span>{t("manage.attempts.filter.to")}</span><EventDateTimePicker ariaLabel={t("manage.attempts.filter.to")} value={to} placeholder={t("manage.attempts.filter.anyTime")} allowClear onChange={value => onChange({to: value})} /></div>
    </>;
}
// The filters both journal tables share: team (or solo participant), team member, task and period. They are named
// in the address as links to the journal have always named them (?teamId=…&challengeId=…&from=…).
export function useJournalFilterSpecs(): FilterSpec[] {
    const t = useT()
    const teamMode = useManager().event.Participation === 1;
    const options = useJournalOptions();
    // The first option of each list is “all of them”, which a filter does not need.
    return [
        {key: "teamId", param: "teamId", kind: "one", label: teamMode ? t("manage.attempts.team") : t("manage.attempts.participant"), options: options.teams.slice(1)},
        ...(teamMode ? [{key: "participantId", param: "participantId", kind: "one" as const, label: t("manage.attempts.participant"), options: options.participants.slice(1)}] : []),
        {key: "challengeId", param: "challengeId", kind: "one", label: t("manage.attempts.challenge"), options: options.challenges.slice(1)},
        {key: "at", param: "from", toParam: "to", kind: "date", label: t("manage.attempts.col.period")},
    ];
}

// An id from the address that is no id is left out rather than sent to the server.
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function journalID(drafts: Record<string, {values?: string[]} | undefined>, key: string): string | null {
    const value = drafts[key]?.values?.[0];
    return value && uuidPattern.test(value) ? value : null;
}
