import {z} from "zod";
import {manageApiError} from "./manage";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

const selection = z.object({ID: z.string().uuid().optional(), ExerciseVersionID: z.string().uuid(), VariantID: z.string().uuid(), Name: z.string().optional(), VariantIndex: z.number().optional(), VariantPosition: z.number().optional(),
    // Set when a dynamic task cannot run in this event: no_infrastructure (listed, not on the board).
    Reason: z.string().optional(),
    // What the list shows about the module; a choice sent back does not need it.
    ExerciseID: z.string().uuid().optional(), Infrastructure: z.boolean().optional(), Own: z.boolean().optional(), InEvent: z.boolean().optional(),
    Variants: z.array(z.object({ID: z.string().uuid(), Index: z.number().int(), Position: z.number().int(), Infrastructure: z.boolean()})).nullish(),
    Tasks: z.array(z.object({Name: z.string(), Difficulty: z.string(), HintCount: z.number().int()})).nullish()});
const selections = z.array(selection).nullish().transform(value => value ?? []);
const settings = z.object({DynamicAllocated: z.boolean(), Selections: selections});
const catalog = list(z.object({ID: z.string().uuid(), ExerciseVersionID: z.string().uuid(), Name: z.string(), Infrastructure: z.boolean(), Eligible: z.boolean().nullish().transform(value => value ?? true), Reason: z.string().nullish().transform(value => value ?? ""), Variants: list(z.object({ID: z.string().uuid(), Index: z.number().int(), Position: z.number().int(), Infrastructure: z.boolean().nullish().transform(value => value ?? false)}))}));
export type PreviewCatalogItem = z.infer<typeof catalog>[number];
export type PreviewSelection = z.infer<typeof selection>;
export type PreviewSettings = z.infer<typeof settings>;
export type PreviewSettingsDraft = Pick<PreviewSettings, "Selections">;
export const previewSettingsKey = (eventID: string) => ["event-preview-settings", eventID] as const;
export const previewSettingsIdentity = (input: PreviewSettingsDraft) => JSON.stringify(input.Selections.map(item => [item.ExerciseVersionID, item.VariantID]));
async function request<T>(eventID: string, path: string, schema: z.ZodType<T>, input?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/participant-preview/${path}`, {method: input ? "PUT" : "GET", credentials: "include", cache: "no-store", headers: {Accept: "application/json", ...(input ? {"Content-Type": "application/json"} : {})}, ...(input ? {body: JSON.stringify(input)} : {})});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}
export const getPreviewSettings = (eventID: string) => request(eventID, "settings", settings);
export const getPreviewCatalog = (eventID: string, search: string) => request(eventID, `catalog?search=${encodeURIComponent(search)}`, catalog);
export const savePreviewSettings = (eventID: string, input: PreviewSettingsDraft) => request(eventID, "settings", settings, {Selections: input.Selections.map(({ExerciseVersionID, VariantID}) => ({ExerciseVersionID, VariantID}))});
