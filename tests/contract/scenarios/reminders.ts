import {describe, it, expect} from "vitest";
import {as, EVENT_ID as E} from "../lib/shim";
import {state} from "../lib/state";
import {refused} from "../lib/expect";
import * as notifications from "@/api/manageNotifications";
import * as requirements from "@/api/manageRequirements";
import * as mail from "@/api/manageMail";

export function reminders() {
    describe("reminders", () => {
        it("the start reminder: the days are the organizer's and the server keeps them", async () => {
            as("org");
            const before = (await notifications.getManageNotificationSubscriptions(E)).find(item => item.SignalType === notifications.REMINDER_SIGNAL && item.Channel === "email");
            expect(before).toBeTruthy();
            const saved = await notifications.putManageNotificationSubscription(E, {SignalType: notifications.REMINDER_SIGNAL, Channel: "email", Enabled: true, Audience: before!.Audience, Config: {days_before_start: 3}});
            expect(notifications.reminderDays(saved)).toBe(3);
            const again = (await notifications.getManageNotificationSubscriptions(E)).find(item => item.SignalType === notifications.REMINDER_SIGNAL && item.Channel === "email");
            expect(notifications.reminderDays(again)).toBe(3);
            await mail.getEventMailSettings(E);
        });

        it("the reminders of a rule need a deadline", async () => {
            as("org");
            const form = state.form!;
            const [rule] = await requirements.getFormAssignments(E, form.ID);
            await refused(requirements.setAssignmentRemind(E, form.ID, rule.ID, true), 400);
            const reminded = await requirements.remindAssignment(E, form.ID, rule.ID);
            expect(reminded).toBeGreaterThanOrEqual(0);
        });

        it("a rule with a deadline takes the reminders", async () => {
            as("org");
            const form = state.form!;
            const deadline = new Date(Date.now() + 3 * 3600_000).toISOString();
            await requirements.createFormRule(E, form.ID, {Rule: {Trigger: "manual", Audience: {kind: "all_captains"}, Presentation: "banner", Dismissible: true, Gates: [], Review: "auto", AfterDeadline: "mark", Subject: "person", Deadline: deadline, Remind: true}, IncludeFuture: false, Enabled: true});
            const rules = await requirements.getFormAssignments(E, form.ID);
            const withDeadline = rules.find(item => item.Rule.Deadline);
            expect(withDeadline?.Rule.Remind).toBe(true);
            await requirements.setAssignmentRemind(E, form.ID, withDeadline!.ID, false);
            expect((await requirements.getFormAssignments(E, form.ID)).find(item => item.ID === withDeadline!.ID)?.Rule.Remind).toBe(false);
        });
    });
}
