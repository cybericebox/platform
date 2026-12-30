import {envelopeData} from "@/api/envelopeData";
import {z} from "zod";
import {readRetryAfter} from "./apiErrors";
import {ManageApiError, manageApiError} from "./manage";
import {requireApiOrigin} from "@/utils/origins";
import {resultsSnapshotSchema, type ResultsBlockRef} from "./manageResults";
import {PublicEventInfoSchema} from "@/types/publicEventInfo";
import {t} from "@/i18n/t";
import {list} from "@/api/wire";

export const liveRefreshDefault = 5;
export const liveRefreshOptions = [2, 3, 5, 10, 15, 20, 30];

const widgetSchema = z.object({
    id: z.string(), type: z.enum(["title", "timer", "chart", "table", "ad_table", "logos", "solves", "announcement", "qr", "podium", "facts", "stages", "clock"]),
    x: z.number().int(), y: z.number().int(), w: z.number().int(), h: z.number().int(),
    props: z.record(z.string(), z.unknown()),
});
const gridSchema = z.object({cols: z.number().int(), rows: z.number().int()});
// Other screen shapes (liveFormats.ts): «auto» or a «custom» placement.
const formatsSchema = z.record(z.string(), z.object({
    mode: z.enum(["auto", "custom"]),
    grid: gridSchema.optional(),
    placements: z.array(z.object({id: z.string(), x: z.number().int(), y: z.number().int(), w: z.number().int(), h: z.number().int()})).optional(),
}));
// A scene (liveScenes.ts): the canvas of one event state.
const sceneSchema = z.object({grid: gridSchema, widgets: list(widgetSchema), formats: formatsSchema.optional()});
// The look of one screen (liveBrand.ts): three colours, a picture with its
// darkening and a logo; everything else on the screen is derived from them.
const brandSchema = z.object({
    background: z.string().optional(), text: z.string().optional(), accent: z.string().optional(),
    image: z.string().optional(), shade: z.number().int().optional(), logo: z.string().optional(),
});
export type LiveBrand = z.output<typeof brandSchema>;
const liveLayoutObject = z.object({
    version: z.number().int(), theme: z.enum(["dark", "light"]),
    aspect: z.enum(["16:9", "16:10", "4:3", "5:3", "custom"]),
    // safeArea: the margin around the canvas for TVs that crop the edges (overscan), % of each side: 0, 2.5 or 5.
    // uppercase: every text of the screen in capitals.
    screen: z.object({width: z.number().int(), height: z.number().int(), anchor: z.enum(["full", "top-left"]), textScale: z.number(), safeArea: z.number().optional(), uppercase: z.boolean().optional()}),
    grid: gridSchema,
    widgets: list(widgetSchema),
    // Results refresh on the open screen, 2–30 s; layouts stored before the
    // setting existed get the default.
    refreshSeconds: z.number().int().optional().transform(value => value || liveRefreshDefault),
    // Absent = the screen looks as the event theme says.
    brand: brandSchema.optional(),
    formats: formatsSchema.optional(),
    // “A separate screen for each state”: the other event states' screens; the
    // layout itself is «running». Absent = “One screen for all states”. A
    // state missing from `scenes` is filled with a copy of «running» on load.
    scenes: z.object({before: sceneSchema.optional(), frozen: sceneSchema.optional(), finished: sceneSchema.optional()}).optional(),
});
export const liveLayoutSchema = liveLayoutObject.transform(layout => withLiveSceneCopies(layout));
export type LiveLayout = z.output<typeof liveLayoutObject>;
export type LiveWidget = LiveLayout["widgets"][number];
export type LiveScene = z.output<typeof sceneSchema>;
const editorSchema = z.object({Published: liveLayoutSchema, Draft: liveLayoutSchema.nullable()});
export type LiveEditor = z.infer<typeof editorSchema>;

const organizers = (id: string): LiveWidget => ({id, type: "logos", x: 1, y: 8, w: 3, h: 1, props: {mode: "fixed", title: t("manage.live.defaultOrganizers")}});
const partners = (id: string): LiveWidget => ({id, type: "logos", x: 4, y: 8, w: 9, h: 1, props: {mode: "carousel", title: t("manage.live.defaultPartners")}});

// The same as the daemon default: one screen for all event states.
export const defaultLiveLayout = (): LiveLayout => ({
    version: 1, theme: "dark", aspect: "16:9", refreshSeconds: liveRefreshDefault, screen: {width: 1920, height: 1080, anchor: "full", textScale: 1, safeArea: 2.5},
    grid: {cols: 12, rows: 8}, widgets: [
        {id: "title", type: "title", x: 1, y: 1, w: 9, h: 1, props: {}},
        {id: "chart", type: "chart", x: 1, y: 2, w: 8, h: 6, props: {}},
        {id: "table", type: "table", x: 9, y: 2, w: 4, h: 6, props: {}},
        organizers("organizers"),
        partners("partners"),
        {id: "timer", type: "timer", x: 10, y: 1, w: 3, h: 1, props: {}},
    ],
});


// Separate screens: every state has one; a state missing from a stored
// layout gets a copy of the running screen.
export function withLiveSceneCopies(layout: LiveLayout): LiveLayout {
    if (!layout.scenes) return layout;
    const copy = {grid: layout.grid, widgets: layout.widgets, ...(layout.formats ? {formats: layout.formats} : {})};
    return {...layout, scenes: {before: layout.scenes.before ?? copy, frozen: layout.scenes.frozen ?? copy, finished: layout.scenes.finished ?? copy}};
}

// 400 code 21122 on publish: the stored draft is invalid (legacy grid below 3×3).
export class LiveDraftInvalidError extends ManageApiError {
    constructor() {
        super(400);
    }
}

async function liveRequest<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", payload?: unknown): Promise<T> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/content/live${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (response.status === 400) {
        const body = z.object({Status: z.object({Code: z.number()})}).safeParse(await response.json().catch(() => null));
        throw body.success && body.data.Status.Code === 21122 ? new LiveDraftInvalidError() : new ManageApiError(400);
    }
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    if (response.status === 204) return schema.parse(undefined);
    return envelopeData(schema, await response.json());
}

export const getManageLive = (eventID: string) => liveRequest(eventID, "", editorSchema);
export const saveManageLiveDraft = (eventID: string, layout: LiveLayout) => liveRequest(eventID, "", z.undefined(), "PUT", {Layout: layout});
export const publishManageLive = (eventID: string) => liveRequest(eventID, "/publish", liveLayoutSchema, "POST");

// Live screens (up to 10): each has a name, its own layout with its draft,
// and its own link. The routes without a screen act on the first one.
const screenLinkInfoSchema = z.object({ID: z.string(), CreatedAt: z.string(), ExpiresAt: z.string().nullable()});
// The kind of board a screen is; the palette offers the blocks of its kind. Only ratings are made for now.
export const liveScreenFormats = ["rating", "ad", "koth"] as const;
export type LiveScreenFormat = typeof liveScreenFormats[number];
const screenSummarySchema = z.object({
    ID: z.string(), Name: z.string(),
    // Standard is the built-in «results page» screen (never deleted); ShownToParticipants marks the one participants see.
    Format: z.enum(liveScreenFormats), Standard: z.boolean(), Published: z.boolean(), ShownToParticipants: z.boolean(), Position: z.number().int(), Version: z.number().int(), HasDraft: z.boolean(), UpdatedAt: z.string(),
    Link: screenLinkInfoSchema.nullable().optional(),
});
export type LiveScreenSummary = z.infer<typeof screenSummarySchema>;
const screensSchema = z.object({Screens: list(screenSummarySchema), Max: z.number().int(), LinksVisible: z.boolean()});
export type LiveScreens = z.infer<typeof screensSchema>;
const screenEditorSchema = screenSummarySchema.extend({Published: liveLayoutSchema, Draft: liveLayoutSchema.nullable()});
export type LiveScreenEditor = z.infer<typeof screenEditorSchema>;
const screenPath = (screenID: string, path = "") => `/screens/${encodeURIComponent(screenID)}${path}`;

export const getLiveScreens = (eventID: string) => liveRequest(eventID, "/screens", screensSchema);
export const setLiveParticipantScreen = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/participants"), screensSchema, "PUT");
export const getLiveScreenEditor = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID), screenEditorSchema);
export const createLiveScreen = (eventID: string, input: {Name?: string; CopyFrom?: string} = {}) => liveRequest(eventID, "/screens", screenSummarySchema, "POST", input);
export const renameLiveScreen = (eventID: string, screenID: string, name: string) => liveRequest(eventID, screenPath(screenID), screenSummarySchema, "PATCH", {Name: name});
export const duplicateLiveScreen = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/duplicate"), screenSummarySchema, "POST", {});
export const deleteLiveScreen = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID), z.undefined(), "DELETE");
export const saveLiveScreenDraft = (eventID: string, screenID: string, layout: LiveLayout) => liveRequest(eventID, screenPath(screenID, "/draft"), z.undefined(), "PUT", {Layout: layout});
export const publishLiveScreen = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/publish"), liveLayoutSchema, "POST");

// The live screen is a manager view (L1): it reads the published layout
// through the management API, so unpublished events work too.
// A screen opened by a moderator picks its screen with ?screen=<id>; without it, the first one.
export const getPublishedLiveLayout = async (eventID: string, screenID?: string | null) =>
    (await liveRequest(eventID, screenID ? `?screen=${encodeURIComponent(screenID)}` : "", editorSchema)).Published;

// A logo for the Live logos widgets: SVG (sanitized by the server), PNG or
// WebP up to 1 MB; the server sniffs the content.
export const liveLogoAccept = ".svg,.png,.webp,image/svg+xml,image/png,image/webp";
export const liveLogoMaxBytes = 1 << 20;
export async function uploadLiveLogo(eventID: string, file: File): Promise<string> {
    const body = new FormData();
    body.append("file", file);
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/content/live/logos`, {method: "POST", credentials: "include", cache: "no-store", body});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: z.object({ImageURL: z.string()})}).parse(await response.json()).Data.ImageURL;
}

// Open live screens poll this light version and reload the layout on a change.
export async function getLiveLayoutVersion(eventID: string, screenID?: string | null): Promise<number> {
    return liveRequest(eventID, `/version${screenID ? `?screen=${encodeURIComponent(screenID)}` : ""}`, z.object({Version: z.number().int()})).then(value => value.Version);
}

// The screen link (“Live view links”): one per screen; a token
// opens that screen on a projector PC that is not signed in.
// The token comes back only when the link is created or regenerated.
export const liveScreenExpiries = ["none", "day", "week", "event_end"] as const;
export type LiveScreenExpiry = typeof liveScreenExpiries[number];
const screenLinkSchema = z.object({ID: z.string(), CreatedAt: z.string(), ExpiresAt: z.string().nullable(), Token: z.string().optional()});
export type LiveScreenLink = z.infer<typeof screenLinkSchema>;

// Every screen has its own link.
export const getLiveScreenLink = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/link"), z.object({Link: screenLinkSchema.nullable()})).then(value => value.Link);
export const issueLiveScreenLink = (eventID: string, screenID: string, expiry: LiveScreenExpiry) => liveRequest(eventID, screenPath(screenID, "/link"), screenLinkSchema, "POST", {Expiry: expiry});
export const regenerateLiveScreenLink = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/link/regenerate"), screenLinkSchema, "POST");
export const revokeLiveScreenLink = (eventID: string, screenID: string) => liveRequest(eventID, screenPath(screenID, "/link"), z.undefined(), "DELETE");

// The URL a screen opens (owner, 2026-10-20): the token is in the query, so
// the event site's server renders the screen in the event's style from the
// first byte. Nothing on the way stores it (no-store, no-referrer) and no
// log writes query values.
export function liveScreenURL(origin: string, token: string): string {
    return `${origin}/live?token=${encodeURIComponent(token)}`;
}

// The header that carries the token to the daemon, so it is in no URL.
export const liveScreenTokenHeader = "X-Live-Screen-Token";

export class LiveScreenLinkError extends Error {
    constructor(readonly status: number) {
        super(`Live screen link request failed: ${status}`);
    }
}

function screenURL(path: string, params: Record<string, string> = {}): string {
    const query = new URLSearchParams(params).toString();
    return `${requireApiOrigin()}/api/events/self/live-screen${path}${query ? `?${query}` : ""}`;
}

async function screenRequest<T>(path: string, token: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    // The event comes from the Origin of this site; no session is used. The token goes in a header.
    const response = await fetch(screenURL(path), {credentials: "omit", cache: "no-store", headers: {Accept: "application/json", [liveScreenTokenHeader]: token}, ...(signal ? {signal} : {})});
    if (!response.ok) throw new LiveScreenLinkError(response.status);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// Stages in the event order: the screen timer counts by them.
// A part that has not opened may come without its name: it is called by its number until the name is due.
const liveStageSchema = z.object({Number: z.number().int().optional(), Name: z.string(), OpensAt: z.string(), ClosesAt: z.string().nullish()})
    // Number 0: a part without a name, told by its times. A number with no name: the name is not due yet.
    .transform(stage => stage.Name || stage.Number === 0 ? stage : {...stage, Name: t("live.stage.numbered", {number: stage.Number ?? 1})});
export const liveScreenByLinkSchema = z.object({
    Event: PublicEventInfoSchema, Layout: liveLayoutSchema, Screen: z.object({ID: z.string(), Name: z.string()}).optional(),
    Stages: list(liveStageSchema),
    // The server's clock, and the moment the next withheld part name is due.
    ServerNow: z.string().optional(),
    NextChangeAt: z.string().nullable().optional(),
});
const atQuery = (at?: string) => at ? `?at=${encodeURIComponent(at)}` : "";
export const getLiveScreenByLink = (token: string, at?: string, signal?: AbortSignal) => screenRequest(atQuery(at), token, liveScreenByLinkSchema, signal);
export type LiveScreenByLink = Awaited<ReturnType<typeof getLiveScreenByLink>>;
// The screen of a results block of a published page, for any reader of the
// page. The answer never carries a screen link.
export async function getResultsBlockScreen(eventID: string, ref: ResultsBlockRef, at?: string, signal?: AbortSignal): Promise<LiveScreenByLink> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(ref.page)}/results/${encodeURIComponent(ref.block)}${atQuery(at)}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"}, ...(signal ? {signal} : {}),
    });
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    return z.object({Data: liveScreenByLinkSchema}).parse(await response.json()).Data;
}
// The screen of the built-in results page; 404 while the event has its own page with the results block.
export async function getResultsPageScreen(eventID: string, at?: string, signal?: AbortSignal): Promise<LiveScreenByLink> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/results/screen${atQuery(at)}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"}, ...(signal ? {signal} : {}),
    });
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    return z.object({Data: liveScreenByLinkSchema}).parse(await response.json()).Data;
}
export const getLiveScreenResultsByLink = (token: string) => screenRequest("/results", token, resultsSnapshotSchema);
export function liveScreenResultsStreamURL(token: string, revision: number, refreshSeconds: number): string {
    // EventSource cannot send headers: the stream alone takes the token in the query.
    return screenURL("/results/live", {token, lastEventId: String(revision), pollInterval: String(refreshSeconds)});
}
