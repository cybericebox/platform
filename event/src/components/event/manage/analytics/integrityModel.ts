import {type IntegrityFlag, integrityKinds} from "@/api/manageAnalyticsIntegrity";
import {t} from "@/i18n/t";
import {modeKey} from "./modeText";

// The journal marker: a neutral hint to review, not a verdict.

export const integrityFlagsKey = (eventID: string) => ["event-analytics-integrity-flags", eventID] as const;

// The precise reason of a kind, one short phrase (the tooltip of the journal).
export const kindReason = (kind: string, teamMode = true) => (integrityKinds as readonly string[]).includes(kind) ? t(modeKey(teamMode, `manage.analytics.integrity.reason.${kind}`)) : kind;

// Flags of the attempts journal by solve: team + task, and the solve id itself.
export type FlagIndex = {byPair: Map<string, IntegrityFlag>; byID: Map<string, IntegrityFlag>};
export const emptyFlagIndex = (): FlagIndex => ({byPair: new Map(), byID: new Map()});

export function indexFlags(flags: IntegrityFlag[]): FlagIndex {
    const index = emptyFlagIndex();
    for (const flag of flags) {
        index.byPair.set(`${flag.TeamID}:${flag.ChallengeID}`, flag);
        index.byID.set(flag.TeamChallengeID, flag);
    }
    return index;
}

type FlagAttempt = {EventTeamID: string; EventChallengeID: string; TeamChallengeID: string; Correct: boolean; ReceivedAt: string};

export function flagOf(index: FlagIndex, attempt: Pick<FlagAttempt, "EventTeamID" | "EventChallengeID" | "TeamChallengeID">): IntegrityFlag | null {
    return index.byID.get(attempt.TeamChallengeID) ?? index.byPair.get(`${attempt.EventTeamID}:${attempt.EventChallengeID}`) ?? null;
}

// Only two causes make a violation: another team's flag, and a task solved without working on it.
const VIOLATION_SIGNALS: readonly string[] = ["cross_flag", "no_work"];
// What the journal marks on an attempt: the correct attempt of a solve flagged for one of the two causes, or the very
// submission of another team's flag, even when incorrect (cross_flag only). Kinds only: no names, no answers.
export function attemptMarker(index: FlagIndex, attempt: FlagAttempt): {flag: IntegrityFlag; kinds: string[]} | null {
    const flag = flagOf(index, attempt);
    if (!flag) return null;
    const received = Date.parse(attempt.ReceivedAt);
    if (attempt.Correct) {
        const kinds = flag.Signals.filter(kind => VIOLATION_SIGNALS.includes(kind));
        return kinds.length ? {flag, kinds} : null;
    }
    return flag.CrossFlagTimes.some(time => Date.parse(time) === received) ? {flag, kinds: ["cross_flag"]} : null;
}

export const markerTooltip = (kinds: string[], teamMode = true) => t("manage.analytics.integrity.marker.tooltip", {kinds: kinds.map(kind => kindReason(kind, teamMode)).join("; ")});
