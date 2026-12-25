import {describe, it, expect} from "vitest";
import {as, until, EVENT_ID as E} from "../lib/shim";
import * as broadcasts from "@/api/manageBroadcasts";
import * as mail from "@/api/manageMail";
import * as participants from "@/api/manageParticipants";
import * as teams from "@/api/manageTeams";
import * as journal from "@/api/manageJournal";
import * as fair from "@/api/manageFairplay";
import * as integrity from "@/api/manageAnalyticsIntegrity";
import * as forms from "@/api/manageFormResponses";
import * as deliveries from "@/api/manageRequirements";

// The readers that take more than the event (the sweep cannot call them): pages with filters and lists under one record.
export function lists() {
    describe("organizer: the pages of a list", () => {
        it("sends a broadcast and reads it, its page and its recipients", async () => {
            as("org");
            const audience = {Kind: "approved", Roles: [], UserIDs: [], TeamIDs: []};
            expect(await broadcasts.countEventBroadcastAudience(E, audience)).toBeGreaterThan(0);
            const sent = await broadcasts.sendEventBroadcast(E, {Channels: ["in_app"], Subject: "", Preheader: "", EmailBody: [], EmailStyling: {}, InAppTitle: "Contract", InAppBody: "", InAppLink: "", Audience: audience});
            expect((await broadcasts.getEventBroadcasts(E, null, 20)).Items.map(item => item.ID)).toContain(sent.ID);
            expect((await broadcasts.getEventBroadcast(E, sent.ID)).ID).toBe(sent.ID);
            await until("the recipients of the broadcast", async () => (await broadcasts.getEventBroadcastDeliveries(E, sent.ID, 1, 50)).Total > 0);
            const first = await broadcasts.getEventBroadcastDeliveries(E, sent.ID, 1, 1);
            expect(first.Items).toHaveLength(1);
        });

        it("reads the filtered and paged lists", async () => {
            as("org");
            await mail.getEventMailJournal(E, mail.emptyMailJournalFilters, null);
            await mail.getEventMailJournal(E, {...mail.emptyMailJournalFilters, channel: "in_app"}, null, 1);
            const people = await participants.getManageParticipants(E, {}, null, 1);
            expect(people.Items).toHaveLength(1);
            const page = await teams.getManageTeams(E, null, {}, 1);
            expect(page.Items).toHaveLength(1);
            await teams.getManageTeamProfile(E, page.Items[0].ID);
            await teams.getManageTeamsTable(E, {}, 1, 10);
            await journal.getEventJournal(E, {...journal.emptyJournalFilters, group: "teams"}, null);
            await fair.getCases(E, {status: "open"});
            await fair.getReports(E, {kind: "problem"});
            await integrity.getAnalyticsIntegrity(E);
            for (const form of await forms.getManageGenericForms(E)) {
                await forms.getManageGenericFormAnswers(E, form.ID);
                await deliveries.getFormDeliveriesPage(E, form.ID);
            }
        });
    });
}
