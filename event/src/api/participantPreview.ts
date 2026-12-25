import {z} from "zod";
import {trackPreviewRunStart} from "./previewRunLifecycle";
import {readApiError, readRetryAfter} from "@/api/apiErrors";
import {LabRuntimeSchema} from "@/api/manageLabs";
import {hintSchema, ownBoardSchema, ParticipantChallengeError, solvesPageSchema, submissionSchema, type OwnChallenge, type AnswerInput} from "@/api/participantChallenges";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

type PreviewTask = Pick<OwnChallenge, "EventChallengeID" | "PreviewSelectionID" | "PreviewTaskID">;
export const previewBoardKey = (eventID: string | undefined) => ["event-participant-preview-board", eventID] as const;
export function previewBase(eventID: string) {
    return `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/participant-preview`;
}
function selectionPath(selectionID: string) {
    if (!selectionID) throw new Error("Preview selection identity is required");
    return `/selections/${encodeURIComponent(selectionID)}`;
}
function taskPath(task: PreviewTask) {
    if (!task.PreviewSelectionID) throw new Error("Preview task has no selection identity");
    return `${selectionPath(task.PreviewSelectionID)}/tasks/${encodeURIComponent(task.PreviewTaskID ?? task.EventChallengeID)}`;
}
async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch(`${previewBase(eventID)}${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(body === undefined ? {} : {"Content-Type": "application/json"})},
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
        const failure = await readApiError(response);
        throw new ParticipantChallengeError(response.status, failure.code, readRetryAfter(response), failure.context);
    }
    if (response.status === 204) return schema.parse(undefined);
    return z.object({Data: schema}).parse(await response.json()).Data;
}
export async function getPreviewBoard(eventID: string) {
    const board = await request(eventID, "/board", ownBoardSchema);
    return {...board, Challenges: board.Challenges.map(task => {
        if (!task.PreviewSelectionID) throw new Error("Preview task has no selection identity");
        return {...task, PreviewTaskID: task.EventChallengeID, ID: `${task.PreviewSelectionID}:${task.ID}`, EventChallengeID: `${task.PreviewSelectionID}:${task.EventChallengeID}`};
    })};
}
export const submitPreviewFlag = (eventID: string, task: PreviewTask, answer: AnswerInput) => request(eventID, `${taskPath(task)}/submit`, submissionSchema, "POST", typeof answer === "string" ? {Flag: answer} : answer);
export const unlockPreviewHint = (eventID: string, task: PreviewTask, hintID: string) => request(eventID, `${taskPath(task)}/hints/${encodeURIComponent(hintID)}/unlock`, hintSchema, "POST");
export async function getPreviewSolves(eventID: string, task: PreviewTask) {
    const page = await request(eventID, `${taskPath(task)}/solves`, solvesPageSchema);
    // A preview run is isolated to its caller: its sole solve is the first one in that run.
    return {...page, Items: page.Items.map(row => ({...row, FirstBlood: row.Own}))};
}
export const previewModuleFileUrl = (eventID: string, selectionID: string, fileID: string) => `${previewBase(eventID)}${selectionPath(selectionID)}/files/${encodeURIComponent(fileID)}`;
export const previewFileUrl = (eventID: string, task: PreviewTask, fileID: string) => `${previewBase(eventID)}${taskPath(task)}/files/${encodeURIComponent(fileID)}`;
const runSchema = z.object({ID: z.string(), SelectionID: z.string(), Dynamic: z.boolean(), ExpiresAt: z.string().nullable()});
// leaseMinutes is the run length of the preview's laboratory (one of the offered ones); absent: the lease in force.
export const startPreviewRun = (eventID: string, selectionID: string, leaseMinutes?: number) => trackPreviewRunStart(eventID, () => request(eventID, `${selectionPath(selectionID)}/start`, runSchema, "POST", leaseMinutes ? {LeaseMinutes: leaseMinutes} : undefined));
export const stopPreviewRun = (eventID: string, selectionID: string) => request(eventID, `${selectionPath(selectionID)}/run`, z.undefined(), "DELETE");
export const resetPreviewRuns = (eventID: string) => request(eventID, "/runs", z.undefined(), "DELETE");
// Ends one of the caller's own test labs (studio or preview) named by a test-lab cap refusal.
export const stopOwnTestLab = (eventID: string, deployID: string) => request(eventID, `/labs/${encodeURIComponent(deployID)}`, z.undefined(), "DELETE");
// The labs holding the caller's test-lab cap, from the refusal's context; EventID marks a participant-mode preview.
const runningLabsSchema = list(z.object({ID: z.string(), Name: z.string().nullish().transform(value => value ?? ""), EventID: z.string().optional()}));
export type RunningTestLab = z.infer<typeof runningLabsSchema>[number];
export function runningTestLabs(context: Record<string, unknown> | undefined): RunningTestLab[] {
    const parsed = runningLabsSchema.safeParse(context?.running);
    return parsed.success ? parsed.data : [];
}
export const previewLabSchema = LabRuntimeSchema.extend({
    ExpiresAt: z.string().nullish(), Expired: z.boolean().nullish().transform(value => value ?? false), Removing: z.boolean().nullish().transform(value => value ?? false),
    VPNConnected: z.boolean().nullable().optional(), VPNProbeURL: z.string().nullish().transform(value => value ?? ""),
});
export type PreviewLab = z.infer<typeof previewLabSchema>;
export async function getPreviewLab(eventID: string, selectionID: string) {
    const lab = await request(eventID, `${selectionPath(selectionID)}/lab`, previewLabSchema);
    return lab.Expired || lab.Removing || !lab.Ready ? {...lab, Ready: false, Access: []} : lab;
}
export const getPreviewVPNConfig = async (eventID: string, selectionID: string) => (await request(eventID, `${selectionPath(selectionID)}/vpn`, z.object({Config: z.string()}))).Config;
export async function openPreviewLabLink(eventID: string, selectionID: string, Device: string, Port: number, screen = false) {
    const result = await request(eventID, `${selectionPath(selectionID)}/proxy`, z.object({URL: z.string().refine(value => !/[?#]/.test(value)), Grant: z.string().min(1), ExpiresAt: z.string()}), "POST", screen ? {Device, Access: "vnc"} : {Device, Port});
    return {url: result.URL, grant: result.Grant, expiresAt: Date.parse(result.ExpiresAt), labID: null, revision: null};
}
