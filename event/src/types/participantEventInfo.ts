import {z} from "zod";
import {blockingSchema} from "@/api/participantChallenges";
import {ResultsAvailabilitySchema} from "@/types/resultsAvailability";

// This shape is returned only after approval for this specific event.
export const ParticipantEventInfoSchema = z.object({
    EventID: z.string().uuid(),
    // An organiser who is here as a member of the hidden team of the organisers.
    Staff: z.boolean().optional(),
    // The obligatory pages this person has agreed with, at their current version.
    AgreedPages: z.array(z.object({Slug: z.string(), Title: z.string(), AgreedAt: z.string()})).nullish(),
    // The pages, forms and new obligatory fields that keep the tasks closed for this person; none: the tasks are open.
    Blocking: z.array(blockingSchema).nullish(),
    // The table is frozen for this person; told also while the tasks are closed.
    ResultsFrozen: z.boolean().optional(),
    UseVPN: z.boolean(),
    CanViewResults: z.boolean(),
    ResultsAvailability: ResultsAvailabilitySchema.optional(),
    CanViewParticipants: z.boolean(),
    ResultsPage: z.string().optional(),
    ResultsPageOwn: z.boolean().optional(),
    Participation: z.union([z.literal(0), z.literal(1)]).nullish(),
    RealName: z.string().optional(),
    Pseudonym: z.string().nullish(),
    DisplayName: z.string().optional(),
    AllowPseudonyms: z.boolean().optional(),
    PseudonymEditable: z.boolean().optional(),
    TeamID: z.string().uuid().nullish(),
    TeamAdmitted: z.boolean().nullish(),
    MinTeamSize: z.number().int().nullish(),
    MaxTeamSize: z.number().int().nullish(),
    // Board presentation (event settings) and whether any task needs the team VPN.
    ShowDifficulty: z.boolean().nullish().transform(value => value ?? true),
    // How the organizer lays out the tasks: a list of big tasks (default) or the denser tiles.
    BoardView: z.enum(["list", "tiles", "columns"]).catch("list").default("list"),
    HasInfrastructureChallenges: z.boolean().nullish().transform(value => value ?? false),
    // How paid hints are charged: reduce the challenge reward, or the balance at unlock.
    HintChargeMode: z.enum(["reward", "balance"]).catch("reward"),
});

export type ParticipantEventInfo = z.infer<typeof ParticipantEventInfoSchema>;
