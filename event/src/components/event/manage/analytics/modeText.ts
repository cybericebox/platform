"use client";

import { useT } from "@/i18n/useT"
import {useManager} from "@/components/event/manage/ManagerShell";
import {t} from "@/i18n/t";

// The names and texts of the analytics follow the participation mode: every text that speaks of teams has a
// `…Solo` twin that speaks of participants.
export function useModeText() {
    const t = useT()
    const teamMode = useManager().event.Participation === 1;
    return {teamMode, tm: (key: string, vars?: Record<string, string | number>) => t(modeKey(teamMode, key), vars)};
}

// A text that does not speak of teams has no twin and is the same in both modes.
export const modeKey = (teamMode: boolean, key: string) => teamMode || t(`${key}Solo`) === `${key}Solo` ? key : `${key}Solo`;
