import {moderatorsFlag, organisersNamed} from "@/utils/teamName";
import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// Corrections of a question: accept one more answer, withdraw the question, or undo an earlier correction. Every
// correction is first previewed (what changes, the table of places); the preview's fingerprint is sent back with the
// reason, and a change of the results meanwhile is a 409 (71964) that asks to look again.
const id = z.string().uuid();
const optionalText = z.string().nullish().transform(value => value ?? null);

export const CORRECTION_KINDS = ["answer", "withdraw", "undo"] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];
export type CorrectionMode = "keep" | "void";

// The detail codes the API reads (object * 100 + detail), as every other code of the app.
export const correctionError = {
    reason: 1961, answer: 1962, mode: 1967, none: 1965, notApplicable: 1963, resultsChanged: 1964, withdrawn: 1966,
} as const;

export const MAX_CORRECTION_REASON = 1000;

const teamRow = z.object({
    Moderators: moderatorsFlag, TeamID: id, TeamName: z.string().nullish().transform(value => value ?? ""),
    PlaceBefore: z.number().int().nullish().transform(value => value ?? null), PlaceAfter: z.number().int().nullish().transform(value => value ?? null),
    PointsBefore: z.number().nullish().transform(value => value ?? 0), PointsAfter: z.number().nullish().transform(value => value ?? 0),
    // How many questions the team has solved, before and after: more means this one counts now.
    SolvedBefore: z.number().int().nullish().transform(value => value ?? 0), SolvedAfter: z.number().int().nullish().transform(value => value ?? 0),
}).transform(organisersNamed("TeamName"));
export const correctionPreviewSchema = z.object({
    Fingerprint: z.string(),
    AttemptsJudged: z.number().int().nullish().transform(value => value ?? 0), TeamsNewlySolved: z.number().int().nullish().transform(value => value ?? 0), TeamsSolvedEarlier: z.number().int().nullish().transform(value => value ?? 0),
    TeamsUnsolved: z.number().int().nullish().transform(value => value ?? 0), HintsRefunded: z.number().int().nullish().transform(value => value ?? 0), TeamsInformed: z.number().int().nullish().transform(value => value ?? 0),
    // Only the teams whose place, points or result change.
    Teams: z.array(teamRow).nullish().transform(value => value ?? []),
});
export type CorrectionPreview = z.infer<typeof correctionPreviewSchema>;
export type CorrectionTeam = z.infer<typeof teamRow>;

const list = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform(value => value ?? []);
// A set of items of a choice (Options) or of a matching table (Matches).
const choiceSchema = z.object({Options: list(id), Matches: list(z.object({Left: id, Right: id}))});
const items = list(z.object({ID: id, Text: z.string()}));
// The items of a choice or a matching question per variant, with what the key holds right and what was accepted since.
export const questionChoicesSchema = z.object({
    Type: z.enum(["one", "many", "match"]),
    Variants: list(z.object({VariantIndex: z.number().int(), Teams: z.number().int(), Options: items, Left: items, Right: items, Key: choiceSchema, Accepted: list(choiceSchema)})),
});
export type QuestionChoices = z.infer<typeof questionChoicesSchema>;
export type QuestionChoiceVariant = QuestionChoices["Variants"][number];
export type CorrectionChoice = {Options?: string[]; Matches?: {Left: string; Right: string}[]};

export const correctionSchema = z.object({
    ID: id, ChallengeID: id, Kind: z.enum(CORRECTION_KINDS).catch("answer"),
    // A choice or a matching question has Choice and VariantIndex instead of Answer.
    Answer: optionalText, Choice: choiceSchema.nullish(), VariantIndex: z.number().int().nullish(), Mode: optionalText, UndoesID: id.nullish().transform(value => value ?? null),
    Reason: z.string().nullish().transform(value => value ?? ""), CreatedBy: id.nullish().transform(value => value ?? null), CreatedAt: z.string(),
    // true while the correction stands (not undone): only such a correction can be undone.
    Standing: z.union([z.boolean(), z.string()]).default(false).transform(value => value === true || value === "true"),
});
export type Correction = z.infer<typeof correctionSchema>;

// Notify: tell the teams the correction touches (the server defaults to yes); sent with the confirmation only.
export type CorrectionRequest = {ChallengeID: string; Kind: CorrectionKind; Answer?: string; /** Accept what that attempt sent, without sending the text. */ AttemptID?: string; Choice?: CorrectionChoice; VariantIndex?: number; Mode?: CorrectionMode; CorrectionID?: string; Notify?: boolean};

async function call<T>(eventID: string, path: string, schema: z.ZodType<T>, method: "GET" | "POST", payload?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/question-corrections${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export const previewCorrection = (eventID: string, request: CorrectionRequest) => call(eventID, "/preview", correctionPreviewSchema, "POST", request);
export const applyCorrection = (eventID: string, request: CorrectionRequest & {Reason: string; Fingerprint: string}) =>
    call(eventID, "", z.object({ID: id, Preview: correctionPreviewSchema}), "POST", request);
// Refused with notApplicable for a typed question: there is nothing to choose from.
export const listQuestionChoices = (eventID: string, challengeID: string) =>
    call(eventID, `/choices?challengeID=${encodeURIComponent(challengeID)}`, questionChoicesSchema, "GET");
export const listCorrections = (eventID: string, challengeID: string) =>
    call(eventID, `?challengeID=${encodeURIComponent(challengeID)}`, z.array(correctionSchema).nullish().transform(value => value ?? []), "GET");
