import {describe, it, expect} from "vitest";
import {as, raw, data, until, EVENT_ID as E} from "../lib/shim";
import * as manage from "@/api/manage";
import * as live from "@/api/manageLive";
import * as results from "@/api/manageResults";
import {getClientEventInfo} from "@/api/clientEventInfo";
import {getParticipantEventInfo} from "@/api/participantEventInfo";
import {refused} from "../lib/expect";

const SETTINGS = "/api/events/" + E + "/manage/results-settings";

// «Who sees the results», with the other settings as they are.
async function visibility(value: 0 | 1 | 2) {
    as("org");
    const now = data(await raw("GET", SETTINGS), "read the settings");
    data(await raw("PUT", SETTINGS, {ScoreboardVisibility: value, FreezeEnabled: now.FreezeEnabled, FreezeMinutes: now.FreezeMinutes, ChartEnabled: now.ChartEnabled, ChartTeams: now.ChartTeams, RowsLimit: now.RowsLimit}), "set the visibility");
}

export function resultsPage() {
    describe("the results page every event has", () => {
        it("is read by a guest and a participant as «Who sees the results» says", async () => {
            await visibility(2);
            as("anon");
            await until("the public results", async () => (await getClientEventInfo()).ResultsAvailability === "available", 30_000);
            expect(await getClientEventInfo()).toMatchObject({ResultsPage: "", ResultsPageOwn: false});
            const screen = await live.getResultsPageScreen(E);
            expect(screen.Layout.widgets.length).toBeGreaterThanOrEqual(1);
            expect((await results.getManageResults(E, "page")).Scoreboard.length).toBeGreaterThanOrEqual(3);
            expect((await raw("GET", "/api/events/" + E + "/results/screen")).status).toBe(200);
            as("p1");
            expect(await getParticipantEventInfo()).toMatchObject({ResultsPage: "", ResultsPageOwn: false});
            expect((await results.getManageResults(E, "page")).Scoreboard.length).toBeGreaterThanOrEqual(3);
            // The projector's view is the staff's only: a results block and this page read without it.
            await refused(results.getManageResults(E, "live"), 403);
        });

        it("is closed to a guest when only participants see the results, and to all when nobody does", async () => {
            await visibility(1);
            as("anon");
            await until("the guest loses the results", async () => (await raw("GET", "/api/events/" + E + "/results/screen")).status === 403, 30_000);
            expect((await getClientEventInfo()).ResultsAvailability).toBe("participants_only");
            as("p1");
            await live.getResultsPageScreen(E);
            await visibility(0);
            as("p1");
            await until("the participant loses the results", async () => (await raw("GET", "/api/events/" + E + "/results/screen")).status === 403, 30_000);
            expect((await getParticipantEventInfo()).ResultsAvailability).toBe("hidden");
            await visibility(2);
        });

        it("gives way to the organizers' own page with the results block", async () => {
            as("org");
            const screen = (await live.getLiveScreens(E)).Screens[0];
            const page = await manage.createManagePage(E, {Slug: "final-table", Title: "Final", Document: {blocks: [{id: "res", type: "results", screenId: screen.ID}]}, Visibility: 0, Navigation: 1, NavigationAfter: ""});
            await manage.publishManagePage(E, page.ID);
            as("anon");
            await until("the built-in page is off", async () => (await raw("GET", "/api/events/" + E + "/results/screen")).status === 404, 30_000);
            await until("the menu leads to the own page", async () => (await getClientEventInfo()).ResultsPage === "final-table", 30_000);
            expect((await getClientEventInfo()).ResultsPageOwn).toBe(true);
            await live.getResultsBlockScreen(E, {page: "final-table", block: "res"});
            expect((await results.getManageResults(E, "page", {page: "final-table", block: "res"})).Scoreboard.length).toBeGreaterThanOrEqual(3);
            as("org");
            await manage.deleteManagePage(E, page.ID);
            // The built-in page comes back a moment later: the readers after this one must find it.
            await until("the built-in page is back", async () => (await raw("GET", "/api/events/" + E + "/results/screen")).status === 200, 60_000);
        });
    });
}
