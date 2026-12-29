import {z} from "zod";
import {LabLifecycleSchema} from "@/api/labLifecycle";
import {manageApiError} from "@/api/manage";
import {answerBody, type AnswerInput, challengeSchema, lastAnswerSchema, type OwnChallenge} from "@/api/participantChallenges";
import {requireApiOrigin} from "@/utils/origins";

// The hidden moderators team: managers solve tasks as a real (hidden) team, so
// their attempts, solves and hints are recorded but never reach the ranking.
function url(eventID: string, path: string): string {
    const api = requireApiOrigin();
    return `${api}/api/events/${encodeURIComponent(eventID)}/manage/labs/moderators${path}`;
}

export async function getModeratorsBoard(eventID: string): Promise<OwnChallenge[]> {
    const response = await fetch(url(eventID, "/board"), {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: challengeSchema.array().nullish().transform(value => value ?? [])}).parse(await response.json()).Data;
}

export const moderatorSubmissionSchema = z.object({
    Correct: z.boolean(), FirstSolve: z.boolean().nullish().transform(value => value ?? false),
    LastAnswer: lastAnswerSchema.nullish().transform(value => value ?? null),
    Lab: LabLifecycleSchema.nullish().transform(value => value ?? null),
});
export type ModeratorSubmission = z.infer<typeof moderatorSubmissionSchema>;

// A real attempt of the moderators team.
export async function submitModeratorFlag(eventID: string, challengeID: string, answer: AnswerInput): Promise<ModeratorSubmission> {
    const response = await fetch(url(eventID, `/challenges/${encodeURIComponent(challengeID)}/submit`), {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify(answerBody(answer)),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: moderatorSubmissionSchema}).parse(await response.json()).Data;
}

export function moderatorFileUrl(eventID: string, challengeID: string, fileID: string): string {
    return url(eventID, `/challenges/${encodeURIComponent(challengeID)}/files/${encodeURIComponent(fileID)}`);
}
