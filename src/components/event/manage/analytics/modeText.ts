"use client";

import {useManager} from "@/components/event/manage/ManagerShell";
import {t} from "@/i18n/t";

// The names and texts of the analytics follow the participation mode: every text that speaks of teams has a
// `…Solo` twin that speaks of participants.
export function useModeText() {
    const teamMode = useManager().event.Participation === 1;
    return {teamMode, tm: (key: string, vars?: Record<string, string | number>) => t(teamMode ? key : `${key}Solo`, vars)};
}
