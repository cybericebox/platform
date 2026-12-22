import {describe, it, expect} from "vitest";
import {as, calls, EVENT_ID as E} from "../lib/shim";

// Every reader that takes only the event: each answer must fit its schema and none may be a 5xx. What cannot work without a
// laboratory, or is asked of a person who is not meant to ask, is listed here with the reason.
const mods = import.meta.glob("/src/api/*.ts");
const SKIP = /^(serverGet|publicFetch|commonPage|commonPageStore|publicEventInfo|participantEventInfo|clientEventInfo|liveScreenServer|authAPI|clientAuth|eventContent|renderKey)$/;
const NEEDS_LAB = new Set(["manageLabs.getManageLabs", "manageLabs.getModeratorChallenges", "manageLabs.getModeratorVPNConfig", "manageLabs.getOwnStandStatus", "manageLabs.getModeratorVPNStatus", "vpn.getVPNStatus"]);
const NOT_THIS_CALL = new Set(["manageLive.getLiveScreenByLink", "manageLive.getLiveScreenResultsByLink", "inbox.getInbox", "participantPreview.getPreviewBoard", "entryCode.getProfileStep"]);

export function sweep() {
    describe("every reader of one argument", () => {
        it("answers in the shape of its schema, as the organizer and as a participant", async () => {
            const checked: string[] = [];
            const failed: string[] = [];
            for (const [path, load] of Object.entries(mods)) {
                const file = path.split("/").pop()!.replace(".ts", "");
                if (/\.test$/.test(file) || SKIP.test(file)) continue;
                const actor = /^participant|^pulse|^eventTeams|^inbox/.test(file) ? "p1" : "org";
                const loaded = (await load()) as Record<string, unknown>;
                for (const [key, fn] of Object.entries(loaded)) {
                    const id = file + "." + key;
                    if (typeof fn !== "function" || !/^(get|list|load)[A-Z]/.test(key) || (fn as (...args: never[]) => unknown).length > 1 || NEEDS_LAB.has(id) || NOT_THIS_CALL.has(id)) continue;
                    as(actor);
                    try { await (fn as (event: string) => Promise<unknown>)(E); checked.push(id); }
                    catch (error) { failed.push(id + ": " + String((error as {issues?: unknown; message?: string}).issues ? JSON.stringify((error as {issues: unknown[]}).issues).slice(0, 300) : (error as Error).message)); }
                }
            }
            expect(failed).toEqual([]);
            expect(checked.length).toBeGreaterThan(40);
        });

        it("no answer of the whole run was a 5xx", () => {
            expect(calls.filter(call => call.status >= 500).map(call => call.actor + " " + call.method + " " + call.path + " " + call.status)).toEqual([]);
        });
    });
}
