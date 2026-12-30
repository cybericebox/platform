import {z} from "zod";
import {analyticsRequest} from "@/api/manageAnalytics";

// What the attempts journal marks (docs/ANTI-CHEAT.md): the unreviewed flagged solves of the whole event. Kinds only: no
// names, no answers, no IP. Sensitive: owner, write moderators and platform admins only.

export const integrityKinds = ["cross_flag", "no_work"] as const;

// The integrity page narrowed to a team and a task (the journal marker links here).
export function integrityPageHref(solve: {TeamID: string; ChallengeID: string}): string {
    return `/manage/fairplay?${new URLSearchParams({challengeId: solve.ChallengeID, teamId: solve.TeamID}).toString()}`;
}

// Unreviewed flagged solves of the whole event, for the attempts journal.
const count = z.number().int();
const flagSchema = z.object({
    TeamChallengeID: z.string(),
    TeamID: z.string(),
    ChallengeID: z.string(),
    Count: count.default(0),
    Signals: z.array(z.string()).nullish().transform(value => value ?? []),
    // The submissions of another team's flag, to mark those attempts.
    CrossFlagTimes: z.array(z.string()).nullish().transform(value => value ?? []),
});
export type IntegrityFlag = z.infer<typeof flagSchema>;

export const getIntegrityFlags = (eventID: string) =>
    analyticsRequest(eventID, "integrity/flags", z.array(flagSchema).nullish().transform(value => value ?? []));
