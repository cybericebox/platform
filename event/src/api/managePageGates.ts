import {z} from "zod";
import {confirmable} from "@/api/stepUp";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

// The agreement a page asks for: what it closes until a person agrees, and who did.
export const agreeAligns = ["left", "center", "right"] as const;
export type AgreeAlign = typeof agreeAligns[number];
export const PageGateSchema = z.object({
    Blocks: list(z.string()),
    Version: z.number().int(),
    Confirmed: z.number().int().default(0),
    Waived: z.number().int().default(0),
    Total: z.number().int().optional(),
    // The words on the agree button at the foot of the page; empty: the usual ones.
    AgreeText: z.string().nullish().transform(value => value ?? ""),
    // Its words once the person has agreed; empty: the usual ones.
    AgreedText: z.string().nullish().transform(value => value ?? ""),
    // Where that button stands at the foot of the page.
    AgreeAlign: z.enum(agreeAligns).catch("left").default("left"),
});
export const MAX_GATE_BUTTON = 40;
export type PageGate = z.infer<typeof PageGateSchema>;

export const gatePersonStates = ["agreed", "waiting", "waived"] as const;
export type GatePersonState = typeof gatePersonStates[number];

export const PageGatePeopleSchema = z.object({
    Items: list(z.object({UserID: z.string(), Name: z.string(), Email: z.string().default(""), TeamName: z.string().default(""), State: z.enum(gatePersonStates), At: z.string().nullable().default(null)})),
    NextCursor: z.string().nullable().default(null),
});
export type PageGatePeople = z.infer<typeof PageGatePeopleSchema>;

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, payload?: unknown): Promise<T> {
    const api = requireApiOrigin();
    const response = await confirmable(() => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/page-gates/${path}`, {
        method: payload === undefined ? "GET" : "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    }));
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export const getPageGate = (eventID: string, pageID: string) => request(eventID, encodeURIComponent(pageID), PageGateSchema);
// Without buttonText, align or agreedText the server keeps what it has.
export const putPageGate = (eventID: string, pageID: string, blocks: string[], reconfirm = false, buttonText?: string, align?: AgreeAlign, agreedText?: string) =>
    request(eventID, encodeURIComponent(pageID), PageGateSchema, {Blocks: blocks, Reconfirm: reconfirm, ...(buttonText === undefined ? {} : {AgreeText: buttonText}), ...(align === undefined ? {} : {AgreeAlign: align}), ...(agreedText === undefined ? {} : {AgreedText: agreedText})});
export function getPageGatePeople(eventID: string, pageID: string, search: string, state: GatePersonState | "", cursor: string | null) {
    const query = new URLSearchParams({...(search ? {search} : {}), ...(state ? {state} : {}), ...(cursor ? {cursor} : {})}).toString();
    return request(eventID, `${encodeURIComponent(pageID)}/people${query ? `?${query}` : ""}`, PageGatePeopleSchema);
}
