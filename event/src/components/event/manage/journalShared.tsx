"use client";

import { useT } from "@/i18n/useT"
import {shortDateTime} from "@ui/table/shortDate";
import {useQuery} from "@tanstack/react-query";
import {getModeratorResults} from "@/api/manageResults";
import {getManageParticipants, type ManageParticipant} from "@/api/manageParticipants";
import {getEventTaskBoards} from "@/api/manageChallenges";
import {useManager} from "./ManagerShell";
import {t} from "@/i18n/t";
import "./journal.css";

// Shared by the “Attempts log” views (attempts and hints).

const all = "all";

// Times are shown in the viewer's own time zone; the table header names it.
export const journalTime = () => ({format: (at: Date) => shortDateTime(at)});

// Challenge filter options: every active board challenge of the event.
async function listChallengeOptions(eventID: string) {
    const boards = await getEventTaskBoards(eventID);
    return boards.flatMap(board => board.Challenges).sort((a, b) => a.Order - b.Order).map(item => ({value: item.ID, label: item.Snapshot.name || t("manage.attempts.challenge")}));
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

