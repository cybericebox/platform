import {z} from "zod";

// The vocabulary of the requirements (a requirement is a delivery of a form with a state), shared by the organiser's and
// the participant's side. The values are the ones of the backend (eventForm model); keep them in step.
export const requirementStates = ["pending", "submitted", "accepted", "returned", "waived", "declined"] as const;
export const reviewModes = ["auto", "organiser"] as const;
export const subjects = ["person", "team"] as const;
export const afterDeadlines = ["mark", "block"] as const;
export const triggers = ["registration_open_completed", "registration_approval_submitted", "after_approval", "event_finished", "at_time", "manual"] as const;
export const audienceKinds = ["signal_subject", "all_participants", "all_captains", "selected_users", "selected_teams", "participants_without_team", "teams_below_size", "by_answer"] as const;
export const presentations = ["modal", "banner", "task"] as const;
// What an unfinished requirement can hold back.
export const gates = ["team.join_or_create", "team.manage", "challenge.submit", "lab.access", "challenge.view"] as const;
// What a rule may be set to hold. The tasks are held with their answers and stands: the narrower gates are only read.
export const chosenGates = gates.filter(gate => gate !== "challenge.submit" && gate !== "lab.access");
export const answerOps = ["equals", "not_equals", "present", "any"] as const;

export type RequirementState = typeof requirementStates[number];
export type ReviewMode = typeof reviewModes[number];
export type Subject = typeof subjects[number];
export type AfterDeadline = typeof afterDeadlines[number];
export type Trigger = typeof triggers[number];
export type AudienceKind = typeof audienceKinds[number];
export type Presentation = typeof presentations[number];
export type Gate = typeof gates[number];
export type AnswerOp = typeof answerOps[number];

// A state the client does not know yet reads as pending rather than breaking the page.
export const requirementStateSchema = z.enum(requirementStates).catch("pending");
export const gateSchema = z.string().transform(value => value as Gate);

const id = z.string().uuid();
export const answerConditionSchema = z.object({
    key: z.string(), op: z.string().transform(value => value as AnswerOp),
    value: z.union([z.string(), z.boolean()]).nullish().transform(value => value ?? undefined),
    values: z.array(z.string()).nullish().transform(value => value ?? undefined),
});
export type AnswerCondition = z.infer<typeof answerConditionSchema>;
export type AnswerConditionInput = {key: string; op: AnswerOp; value?: string | boolean; values?: string[]};

// The keys of an audience are lower case on the wire.
export const audienceSchema = z.object({
    kind: z.string().transform(value => value as AudienceKind),
    user_ids: z.array(id).nullish().transform(value => value ?? undefined),
    team_ids: z.array(id).nullish().transform(value => value ?? undefined),
    below_size: z.number().int().nullish().transform(value => value ?? undefined),
    answer: answerConditionSchema.nullish().transform(value => value ?? undefined),
});
export type Audience = z.infer<typeof audienceSchema>;

// The rule of a delivery (Assignment of the backend: its keys are the field names).
export const ruleSchema = z.object({
    Trigger: z.string().transform(value => value as Trigger),
    Audience: audienceSchema,
    Presentation: z.string().transform(value => value as Presentation),
    Dismissible: z.boolean().nullish().transform(value => value ?? false),
    At: z.string().nullish().transform(value => value ?? null),
    Gates: z.array(gateSchema).nullish().transform(value => value ?? []),
    // Empty means auto and person on the wire.
    Review: z.string().nullish().transform(value => (value || "auto") as ReviewMode),
    Deadline: z.string().nullish().transform(value => value ?? null),
    AfterDeadline: z.string().nullish().transform(value => (value || "mark") as AfterDeadline),
    Subject: z.string().nullish().transform(value => (value || "person") as Subject),
    // The automatic reminders before and after the deadline (need a deadline).
    Remind: z.boolean().nullish().transform(value => value ?? false),
});
export type Rule = z.infer<typeof ruleSchema>;
// What is sent: the same keys, the audience in its own lower-case keys.
export type RuleInput = {
    Trigger: Trigger; Audience: {kind: AudienceKind; user_ids?: string[]; team_ids?: string[]; below_size?: number; answer?: AnswerConditionInput};
    Presentation: Presentation; Dismissible: boolean; At?: string | null; Gates: Gate[]; Review: ReviewMode; Deadline?: string | null; AfterDeadline: AfterDeadline; Subject: Subject; Remind?: boolean;
};
