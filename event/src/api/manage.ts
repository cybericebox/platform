import {envelopeData} from "@/api/envelopeData";
import {attemptLimit} from "@/api/attemptLimit";
import {confirmable} from "@/api/stepUp";
import {z} from "zod";
import {uploadWithProgress} from "@ui/controls/upload-with-progress";
import {readApiError, readRetryAfter} from "@/api/apiErrors";
import {EventThemeSchema} from "@/types/eventTheme";
import {ContentDocumentSchema, ContentValueSchema, ContentRichTextSchema, type ContentDocument} from "@/types/eventContent";
import {ContentVariableCatalogSchema} from "@/components/event/content/variableCatalog";
import {requireApiOrigin} from "@/utils/origins";
import {forgetVersion, rememberVersion, versionedRead, versionedWrite, versionOfTime} from "@/api/versioned";
import {redirectToSecondFactor, SECOND_FACTOR_ENROLMENT_REQUIRED} from "@/utils/signInRedirect";
import {needSecondFactor, SECOND_FACTOR_NEEDED} from "@/lib/secondFactorNeeded";
import {list} from "@/api/wire";

const themeSchema = EventThemeSchema;
const optionalLimit = z.number().int().positive().nullable();

export const LabPolicySchema = z.object({
    SnapshotMode: z.enum(["skip", "required"]).catch("skip"),
    MaxActiveLabsPerTeam: z.number().int().min(1).max(1000).nullable(),
    RetentionMinutes: z.number().int().min(0).max(10080),
});
export type LabPolicy = z.infer<typeof LabPolicySchema>;

export const ManageConfigSchema = z.object({
    EventID: z.string().uuid(),
    LabPolicy: LabPolicySchema.nullish().transform(value => value ?? null),
    Participation: z.union([z.literal(0), z.literal(1), z.null()]),
    Registration: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    ScoreboardVisibility: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    ParticipantsVisibility: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    PreviewDescription: z.string(),
    PreviewPicture: z.string(),
    FooterSignature: ContentRichTextSchema.nullish(),
    MaxTeamSize: z.number().int().positive(),
    MinTeamSize: optionalLimit,
    MaxTeams: optionalLimit,
    // Admin-owned at event creation; read-only for moderators.
    InfrastructureAllowed: z.boolean().nullish().transform(value => value ?? false),
    // Where the event takes place. Absent from an older server; a PUT without it keeps the saved one.
    Venue: z.enum(["online", "onsite", "hybrid"]).optional().catch(undefined),
    AllowPseudonyms: z.boolean().nullish().transform(value => value ?? false),
    ShowDifficulty: z.boolean().nullish().transform(value => value ?? true),
    ShowTags: z.boolean().nullish().transform(value => value ?? false),
    // reward (default): unlocked hints reduce the solve's reward; balance: charged at unlock.
    HintChargeMode: z.enum(["reward", "balance"]).catch("reward"),
    // Wrong flag submissions allowed per team and task; null = unlimited. A task can override it.
    MaxFlagAttempts: attemptLimit,
    // The same for choice and matching tasks, where guessing is cheap (1 on a new event). A task can override it.
    // Choice and matching tasks credit the right marks of a not fully right answer. A PUT without it keeps the saved value.
    // all_ready (competition): a task shows once ready for every team; as_ready (training): per team. Locked after the start.
    TaskRevealMode: z.enum(["all_ready", "as_ready"]).catch("all_ready"),
    // Participant countdown to the start, and to the finish during its last N minutes.
    // Off (default): a part is named to participants, guests and hall screens only once it opens.
    ShowPartNamesBeforeOpen: z.boolean().optional(),
    ShowStartCountdown: z.boolean().nullish().transform(value => value ?? true),
    ShowFinishCountdown: z.boolean().nullish().transform(value => value ?? true),
    FinishCountdownMinutes: z.number().int().min(1).max(1440).nullish().transform(value => value ?? 10),
    // before_end: the time-left countdown shows during the last N minutes; from_start: from the start of the current stage (of the event without stages).
    FinishCountdownMode: z.enum(["before_end", "from_start"]).catch("before_end"),
    Theme: themeSchema,
    // How the participant board is drawn: the list of big tasks, or the questions as tiles in groups. Absent: the list.
    BoardView: z.enum(["list", "tiles", "columns"]).catch("list").optional(),
    UpdatedAt: z.string(),
});

export type ManageConfig = z.infer<typeof ManageConfigSchema>;
type CountdownKey = "ShowStartCountdown" | "ShowFinishCountdown" | "FinishCountdownMinutes" | "FinishCountdownMode";
// The countdown fields are optional: a PUT without them keeps the saved values.
export type ManageConfigInput = Omit<ManageConfig, "EventID" | "Theme" | "UpdatedAt" | "InfrastructureAllowed" | "LabPolicy" | "FooterSignature" | "BoardView" | "ShowPartNamesBeforeOpen" | CountdownKey> & Partial<Pick<ManageConfig, CountdownKey | "BoardView" | "ShowPartNamesBeforeOpen">> & {
    LabPolicy?: LabPolicy;
    // Sent with one save: the number of ready teams the organizer agreed to leave outside new size limits.
    ConfirmedTeamsLosing?: number;
    // With it: the organiser's text to the captains of those teams.
    CaptainsMessage?: string;
};

// Every config PUT sends the full input so no setting is silently reset.
export function manageConfigInput(config: ManageConfig): ManageConfigInput {
    return {
        ...(config.LabPolicy ? {LabPolicy: config.LabPolicy} : {}),
        ...(config.Venue ? {Venue: config.Venue} : {}),
        Participation: config.Participation, Registration: config.Registration,
        ScoreboardVisibility: config.ScoreboardVisibility, ParticipantsVisibility: config.ParticipantsVisibility,
        PreviewDescription: config.PreviewDescription, PreviewPicture: config.PreviewPicture,
        MaxTeamSize: config.MaxTeamSize, MinTeamSize: config.MinTeamSize, MaxTeams: config.MaxTeams,
        AllowPseudonyms: config.AllowPseudonyms,
        ShowDifficulty: config.ShowDifficulty, ShowTags: config.ShowTags, HintChargeMode: config.HintChargeMode, MaxFlagAttempts: config.MaxFlagAttempts, TaskRevealMode: config.TaskRevealMode,
    };
}
export type ManageThemeInput = Pick<ManageConfig["Theme"], "Brand" | "Accent">;
export type BrandAssetChange = {Action: "keep" | "remove" | "replace"; FileID?: string};
export type ManageGeneralInput = {Name: string; Description: string; Preview: BrandAssetChange};
export type ManageAppearanceInput = ManageThemeInput & {FooterSignature?: ManageConfig["FooterSignature"]; Logo: BrandAssetChange; Favicon: BrandAssetChange};

export const ManageLifecycleSchema = z.object({
    Configured: z.boolean(),
    JoinPolicy: z.union([z.literal(0), z.literal(1)]),
    PublishAt: z.string().nullable(),
    StartAt: z.string().nullable(),
    FinishAt: z.string().nullable(),
    WithdrawAt: z.string().nullable(),
    Status: z.enum(["not_published", "published", "started", "finished", "withdrawn"]).catch("not_published"),
    // The publication waits: something required is missing (the codes of the server's publication gate).
    PublishHeld: z.boolean().nullish().transform(value => value ?? false),
    PublishMissing: z.array(z.string()).nullish().transform(value => value ?? []),
    // The window the platform gave the event, read only. Absent from an older backend.
    AccessFrom: z.string().nullish(),
    AccessUntil: z.string().nullish(),
    UpdatedAt: z.string(),
    Infrastructure: z.object({HasDynamicLabs: z.boolean(), LaboratoriesAvailable: z.boolean(), RequiresVPN: z.boolean(), CanStart: z.boolean(), Reason: z.string().nullable().optional()}),
});
export type ManageLifecycle = z.infer<typeof ManageLifecycleSchema>;
// The start and the end of the event are its parts'; they are saved with the schedule (api/manageStages).
export type ManageLifecycleInput = Pick<ManageLifecycle, "JoinPolicy" | "PublishAt" | "WithdrawAt">;

// The difficulties of the points table, easiest first.
export const POINTS_LEVELS = ["elementary", "easy", "medium", "hard", "expert"] as const;
const points = z.number().int();
export const PointsTableSchema = z.object({elementary: points, easy: points, medium: points, hard: points, expert: points});
export type PointsTable = z.infer<typeof PointsTableSchema>;

export const ManageScoringSchema = z.object({
    Mode: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    // Dynamic scoring goes from the task's points down to this percent of them.
    MinPercent: z.number().int(), FloorAtPercent: z.number().int(),
    ForceEventScoring: z.boolean(),
    // What an added task is worth by its difficulty; locked once the event has started.
    PointsByDifficulty: PointsTableSchema,
    // Percent of a task's maximum for the first, second and third solve; all zero is off. Absent from an older backend.
    FirstSolveBonus: z.tuple([z.number().int(), z.number().int(), z.number().int()]).optional(),
    UpdatedAt: z.string(),
});
export type ManageScoring = z.infer<typeof ManageScoringSchema>;
export type ManageScoringInput = Omit<ManageScoring, "UpdatedAt">;

export const ManageContentSchema = z.object({
    Landing: ContentDocumentSchema,
    // Saved but unpublished landing; the site keeps showing Landing.
    LandingDraft: ContentDocumentSchema.nullable().default(null),
    Live: z.unknown(),
    Variables: z.record(z.string(), ContentValueSchema),
});
export type ManageContent = z.infer<typeof ManageContentSchema> & {Version?: string};
const PageVisibilitySchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
// The event site has one menu: a page is in the navbar (1) or nowhere (0).
const PageNavigationSchema = z.union([z.literal(0), z.literal(1)]);
// "first" | "challenges" | "results" | page ID | "" (keep the current place).
export const ManagePageDraftSchema = z.object({
    Slug: z.string(), Title: z.string(), Document: ContentDocumentSchema,
    Visibility: PageVisibilitySchema, Navigation: PageNavigationSchema, NavigationAfter: z.string().nullish().transform(value => value ?? ""),
});
// Top-level fields are the published version (a never-published page shows its
// current content and PublishedAt null); Draft holds unpublished changes.
export const ManagePageSchema = z.object({
    ID: z.string().uuid(), Slug: z.string(), Title: z.string(), Document: ContentDocumentSchema,
    Visibility: PageVisibilitySchema,
    Navigation: PageNavigationSchema,
    NavigationOrder: z.number().int(),
    Draft: ManagePageDraftSchema.nullable().default(null),
    PublishedAt: z.string().nullable().default(null),
    // The moment of the last write: the version an editor's text is made against.
    UpdatedAt: z.string().optional(),
});
export type ManagePage = z.infer<typeof ManagePageSchema>;
export type ManagePageInput = z.infer<typeof ManagePageDraftSchema>;

// The editor works on the draft when there is one, otherwise on the published page.
export function editablePage(page: ManagePage): ManagePageInput {
    return page.Draft ?? {Slug: page.Slug, Title: page.Title, Document: page.Document, Visibility: page.Visibility, Navigation: page.Navigation, NavigationAfter: ""};
}

export class ManageApiError extends Error {
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number, readonly context?: Record<string, unknown>, readonly requestId?: string) {
        super(`Event management request failed: ${status}`);
    }
}

export async function manageApiError(response: Response): Promise<ManageApiError> {
    const {code, context} = await readApiError(response);
    // Held at enrolment: every management call answers this until the second factor is set up, so go there.
    if (response.status === 403 && code === SECOND_FACTOR_ENROLMENT_REQUIRED) redirectToSecondFactor();
    // The right is held but sleeps: say what to add.
    if (response.status === 403 && code === SECOND_FACTOR_NEEDED) needSecondFactor();
    return new ManageApiError(response.status, code, readRetryAfter(response), context, response.headers.get("X-Request-ID") ?? undefined);
}

// InfrastructureAllowed is the admin's creation-time decision; it gates “Stands”.
// CanExport: CSV exports and report downloads (owner, write moderators, platform admins; never a viewer).
// Inactive: the rights the caller holds that wait for a second factor.
// Keys: the event keys the caller holds (absent from an older backend: then CanManage decides).
const accessSchema = z.object({CanManage: z.boolean(), CanExport: z.boolean(), InfrastructureAllowed: z.boolean().nullish().transform(value => value ?? false), Keys: z.array(z.string()).optional(), Inactive: z.array(z.string()).nullish().transform(value => value ?? [])});
const nameSchema = z.object({Name: z.string()});

const ifMatch = (version?: string): Record<string, string> => version ? {"If-Match": version} : {};

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const api = requireApiOrigin();
    const send = (version: Record<string, string> = {}) => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method,
        credentials: "include",
        cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"}), ...version},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const scope = versionScope(path, method);
    const response = await confirmable(() => !scope ? send() : method === "GET" ? versionedRead(eventID, scope, send) : versionedWrite(eventID, scope, send));
    if (!response.ok) throw await manageApiError(response);
    if (response.status === 204) return schema.parse(undefined);
    return envelopeData(schema, await response.json());
}

// Which versioned object a path reads or writes; the server keeps the schedule and the scoring on the event itself, and the
// general, appearance and theme saves on the config. A page is read by its address and written by its id (see getManagePage).
function versionScope(path: string, method: string): string | undefined {
    if (path === "config" || path === "theme" || path === "general" || path === "appearance") return "config";
    if (path === "lifecycle" || path === "scoring" || path === "name") return "event";
    const page = method === "GET" ? null : /^pages\/([^/]+)(\/publish|\/draft)?$/.exec(path);
    return page ? `page:${decodeURIComponent(page[1])}` : undefined;
}

export const getManageAccess = (eventID: string) => request(eventID, "access", accessSchema);
export const getManageName = (eventID: string) => request(eventID, "name", nameSchema);
export const putManageName = (eventID: string, name: string) => request(eventID, "name", nameSchema, "PUT", {Name: name});
export const getManageConfig = (eventID: string) => request(eventID, "config", ManageConfigSchema);
export const putManageConfig = (eventID: string, config: ManageConfigInput) => request(eventID, "config", ManageConfigSchema, "PUT", config);
export const putManageTheme = (eventID: string, theme: ManageThemeInput) => request(eventID, "theme", ManageConfigSchema, "PUT", theme);

const generalResultSchema = z.object({Name: z.string(), Config: ManageConfigSchema});
const appearanceResultSchema = z.object({Config: ManageConfigSchema, LogoURL: z.string(), FaviconURL: z.string()});
// These two answer with the config inside and no ETag. The general save also renames the event.
export const putManageGeneral = async (eventID: string, input: ManageGeneralInput) => {
    const result = await request(eventID, "general", generalResultSchema, "PUT", input);
    rememberVersion(eventID, "config", versionOfTime(result.Config.UpdatedAt));
    forgetVersion(eventID, "event");
    return result;
};
export const putManageAppearance = async (eventID: string, input: ManageAppearanceInput) => {
    const result = await request(eventID, "appearance", appearanceResultSchema, "PUT", input);
    rememberVersion(eventID, "config", versionOfTime(result.Config.UpdatedAt));
    return result;
};

export async function uploadManageBrandDraft(eventID: string, kind: "preview" | "logo" | "favicon", file: File, onProgress?: (percent: number) => void): Promise<string> {
    const api = requireApiOrigin();
    const body = new FormData();
    body.append("file", file);
    const url = `${api}/api/events/${encodeURIComponent(eventID)}/manage/brand-drafts/${kind}`;
    const response = onProgress ? await uploadWithProgress(url, body, onProgress) : await fetch(url, {
        method: "POST", credentials: "include", cache: "no-store", body,
    });
    if (!response.ok) throw await manageApiError(response);
    const envelope = z.object({Data: z.object({FileID: z.string().uuid()})}).parse(await response.json());
    return envelope.Data.FileID;
}

export async function uploadManageBannerImage(eventID: string, file: File): Promise<string> {
    const api = requireApiOrigin();
    const body = new FormData();
    body.append("file", file);
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/content-images`, {
        method: "POST", credentials: "include", cache: "no-store", body,
    });
    if (!response.ok) throw await manageApiError(response);
    const envelope = z.object({Data: z.object({ImageURL: z.string()})}).parse(await response.json());
    return envelope.Data.ImageURL;
}

export async function uploadManageLogo(eventID: string, file: File): Promise<string> {
    const api = requireApiOrigin();
    const body = new FormData();
    body.append("file", file);
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/logo`, {
        method: "POST", credentials: "include", cache: "no-store", body,
    });
    if (!response.ok) throw await manageApiError(response);
    const envelope = z.object({Data: z.object({LogoURL: z.string()})}).parse(await response.json());
    return envelope.Data.LogoURL;
}

export async function removeManageLogo(eventID: string): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/logo`, {
        method: "DELETE", credentials: "include", cache: "no-store",
    });
    if (!response.ok) throw await manageApiError(response);
}

export async function uploadManagePreviewPicture(eventID: string, file: File): Promise<string> {
    const api = requireApiOrigin();
    const body = new FormData();
    body.append("file", file);
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/preview-picture`, {
        method: "POST", credentials: "include", cache: "no-store", body,
    });
    if (!response.ok) throw await manageApiError(response);
    const envelope = z.object({Data: z.object({PreviewPicture: z.string()})}).parse(await response.json());
    return envelope.Data.PreviewPicture;
}

export async function removeManagePreviewPicture(eventID: string): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/preview-picture`, {
        method: "DELETE", credentials: "include", cache: "no-store",
    });
    if (!response.ok) throw await manageApiError(response);
    forgetVersion(eventID, "config");
}
export const getManageLifecycle = (eventID: string) => request(eventID, "lifecycle", ManageLifecycleSchema);
export const putManageLifecycle = (eventID: string, input: ManageLifecycleInput) => request(eventID, "lifecycle", ManageLifecycleSchema, "PUT", input);
export const getManageScoring = (eventID: string) => request(eventID, "scoring", ManageScoringSchema);
export const putManageScoring = (eventID: string, input: ManageScoringInput) => request(eventID, "scoring", ManageScoringSchema, "PUT", input);
// The main page has a version of its own (the ETag of the read): a write sends the one the editor started from.
export const getManageContent = async (eventID: string): Promise<ManageContent> => {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/content`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    const content = z.object({Data: ManageContentSchema}).parse(await response.json()).Data;
    return {...content, Version: response.headers?.get("ETag") ?? ""};
};
export const getManageContentVariables = (eventID: string) => request(eventID, "content/variables", ContentVariableCatalogSchema);
export const getManagePage = async (eventID: string, slug: string) => {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/pages/${encodeURIComponent(slug)}`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    const version = response.headers?.get("ETag") ?? "";
    const page = z.object({Data: ManagePageSchema}).parse(await response.json()).Data;
    rememberVersion(eventID, `page:${page.ID}`, version);
    return page;
};
export const getManagePages = (eventID: string) => request(eventID, "pages", list(ManagePageSchema));
// Create and save store a draft; only publish makes the page (with its settings
// and navbar place) public.
export const createManagePage = (eventID: string, page: ManagePageInput) => request(eventID, "pages", ManagePageSchema, "POST", page);
// `base`: the moment of the page the editor's text was started from. A page read again meanwhile never lends its newer
// version to older text.
export const saveManagePageDraft = (eventID: string, pageID: string, page: ManagePageInput, base?: string) => {
    if (base) rememberVersion(eventID, `page:${pageID}`, versionOfTime(base));
    return request(eventID, `pages/${encodeURIComponent(pageID)}`, ManagePageSchema, "PUT", page);
};
export const publishManagePage = (eventID: string, pageID: string) => request(eventID, `pages/${encodeURIComponent(pageID)}/publish`, ManagePageSchema, "POST");
export const discardManagePageDraft = (eventID: string, pageID: string) => request(eventID, `pages/${encodeURIComponent(pageID)}/draft`, z.undefined(), "DELETE");
export const deleteManagePage = (eventID: string, pageID: string) => request(eventID, `pages/${encodeURIComponent(pageID)}`, z.undefined(), "DELETE");
export async function publishManageLanding(eventID: string, version?: string): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/content/landing/publish`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json", ...ifMatch(version)},
    });
    if (!response.ok) throw await manageApiError(response);
}
// Takes the main page off the site: there is none then, and its text stays as the draft.
export const unpublishManageLanding = (eventID: string) => request(eventID, "content/landing/publish", z.undefined(), "DELETE");
export const discardManageLandingDraft = (eventID: string) => request(eventID, "content/landing/draft", z.undefined(), "DELETE");

// Saves the landing draft; the site keeps the published landing until publish.
/** Writes the draft of the main page; answers with its new version. */
export async function putManageLanding(eventID: string, document: ContentDocument, version?: string): Promise<string> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/content/landing`, {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json", ...ifMatch(version)},
        body: JSON.stringify({Document: document}),
    });
    if (!response.ok) throw await manageApiError(response);
    return response.headers?.get("ETag") ?? "";
}
