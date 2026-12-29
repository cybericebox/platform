import {describe, it, expect} from "vitest";
import {as, raw, data, users, COOKIE_NAME, EVENT_ID as E, type Actor} from "../lib/shim";
import * as codes from "@/api/entryCode";
import {getManageConfig, manageConfigInput, putManageConfig} from "@/api/manage";
import {sendInvitations} from "@/api/manageInvites";
import {getCurrentUser} from "@/api/clientAuth";
import {isProfileStepRequired} from "@/api/apiErrors";

// The sign-in with an organizer's code: the switch, the code, the session of this event only, the step of an account
// that was never set up, and the refusals the pages word.
const coded = "coded" as Actor;
const refusal = (call: Promise<unknown>) => call.then(() => ({status: 200, code: 0}), (error: {status: number; code?: number}) => ({status: error.status, code: error.code ?? 0}));

// Signs in with a code and keeps the cookie the server set as one more actor.
async function signIn(code: string) {
    const send = globalThis.fetch;
    let cookie = "";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await send(input, init);
        const set = response.headers.get("set-cookie") ?? "";
        const mine = set.split(", ").map(part => part.split(";")[0]).find(part => part.startsWith(COOKIE_NAME + "="));
        if (mine) cookie = decodeURIComponent(mine.slice(COOKIE_NAME.length + 1));
        return response;
    }) as typeof fetch;
    try { as("anon"); await codes.signInByCode(code); } finally { globalThis.fetch = send; }
    expect(cookie, "the session cookie").not.toBe("");
    users.coded = {id: "", email: "", cookie};
}

export function entrycode() {
    describe("entry codes", () => {
        let person = "";

        it("is off until the organizer switches it on", async () => {
            // Sign-in by code is for people in the room: an online event, the default, has none.
            as("org");
            await putManageConfig(E, {...manageConfigInput(await getManageConfig(E)), Venue: "onsite"});
            as("anon");
            expect(await codes.getSignInCodeEnabled()).toBe(false);
            as("org");
            expect(await codes.getManageSignInCode(E)).toBe(false);
            expect(await refusal(codes.issueSignInCode(E, users.p1.id))).toEqual({status: 409, code: 445});
            await codes.putManageSignInCode(E, true);
            expect(await codes.getManageSignInCode(E)).toBe(true);
            as("anon");
            expect(await codes.getSignInCodeEnabled()).toBe(true);
        });

        it("refuses a wrong code and a code for oneself", async () => {
            as("anon");
            expect(await refusal(codes.signInByCode("AAAA-AAAA"))).toEqual({status: 400, code: 446});
            as("org");
            const me = data(await raw("GET", "/api/auth/me"), "who am I") as {ID: string};
            expect((await refusal(codes.issueSignInCode(E, me.ID))).status).toBe(409);
        });

        it("lets an invited person who never set the account up in, through the one step", async () => {
            as("org");
            const [invited] = await sendInvitations(E, [{Email: "walk-up@example.test"}], undefined, false);
            person = invited.UserID!;
            const issued = await codes.issueSignInCode(E, person);
            expect(issued.Code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
            expect(Date.parse(issued.ExpiresAt)).toBeGreaterThan(Date.now());

            await signIn(issued.Code);
            as(coded);
            const blocked = await getCurrentUser().then(() => null, error => error as unknown);
            expect(isProfileStepRequired(blocked)).toBe(true);
            const step = await codes.getProfileStep();
            expect(step.Required).toBe(true);
            await codes.completeProfileStep({FirstName: "Walk", LastName: "Up", AcceptedDocuments: step.Documents});
            const me = await getCurrentUser();
            expect(me).toMatchObject({FirstName: "Walk", LastName: "Up", Email: "", EventOnly: E, ProfileUnfinished: true});
            expect((await raw("GET", "/api/events/self/join/info")).status).toBe(200);
        });

        it("works once", async () => {
            as("org");
            const issued = await codes.issueSignInCode(E, users.p1.id);
            await signIn(issued.Code);
            as(coded);
            expect((await getCurrentUser())?.EventOnly).toBe(E);
            expect((await codes.getProfileStep()).Required).toBe(false);
            expect((await raw("GET", "/api/events/" + E + "/manage/config")).status).toBeGreaterThanOrEqual(401);
            as("anon");
            expect(await refusal(codes.signInByCode(issued.Code))).toEqual({status: 400, code: 446});
        });

        it("is switched off again", async () => {
            as("org");
            await codes.putManageSignInCode(E, false);
            expect(await codes.getManageSignInCode(E)).toBe(false);
            as("anon");
            expect(await codes.getSignInCodeEnabled()).toBe(false);
        });
    });
}
