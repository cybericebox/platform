import type {Trigger} from "@/api/requirements";

// A trigger of the signal kind fires when a person passes a moment of the registration.
export const signalTriggers: Trigger[] = ["registration_open_completed", "registration_approval_submitted", "after_approval"];

// The triggers that can happen in this event. Registration: 0 = by invitation, 1 = with approval, 2 = open; an invitation ends
// like an open registration, an application has its own two moments. A rule that is already stored keeps its label as it is.
export function triggersFor(registration: number): Trigger[] {
    const signal: Trigger[] = registration === 1 ? ["registration_approval_submitted", "after_approval"] : ["registration_open_completed"];
    return ["manual", ...signal, "at_time", "event_finished"];
}

export type RuleSlot = "at" | "deadline" | "audience";

// What the server says about a refused rule (context field and reason, a closed list) as the text for the field it is about.
// An unknown reason has no field of its own: the text of the form.
export function ruleRefusal(context: Record<string, unknown> | undefined): {slot: RuleSlot; key: string} | null {
    switch (context?.reason) {
        case "time_required": return {slot: "at", key: "manage.requirements.rule.atRequired"};
        case "deadline_required_to_block": return {slot: "deadline", key: "manage.requirements.rule.deadlineRequired"};
        case "deadline_required_to_remind": return {slot: "deadline", key: "manage.requirements.rule.deadlineRemindRequired"};
        case "audience_threshold_required": return {slot: "audience", key: "manage.requirements.rule.belowSizeInvalid"};
        case "audience_condition_required": return {slot: "audience", key: "manage.requirements.rule.valueRequired"};
        case "audience_condition_invalid": return {slot: "audience", key: "manage.requirements.rule.conditionInvalid"};
        default: return null;
    }
}
