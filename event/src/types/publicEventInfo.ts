import {z} from "zod";
import {EventThemeSchema} from "@/types/eventTheme";
import {ContentRichTextSchema} from "@/types/eventContent";
import {ResultsAvailabilitySchema} from "@/types/resultsAvailability";

export const PublicEventInfoSchema = z.object({
    EventID: z.string().uuid(),
    Tag: z.string(),
    Name: z.string(),
    StartTime: z.string(),
    FinishTime: z.string().nullable(),
    Status: z.number().int(),
    Participation: z.number().int().nullable(),
    Registration: z.number().int(),
    // Whether one may register right now (the join period counted); absent from a backend that has not learnt it yet.
    RegistrationOpen: z.boolean().optional(),
    // When the event appeared: the wait before the start is counted from it.
    PublishTime: z.string().optional(),
    CanViewResults: z.boolean(),
    ResultsAvailability: ResultsAvailabilitySchema.optional(),
    CanViewParticipants: z.boolean(),
    // The organizers' own page with the results block: its slug only when this viewer may open it. Own says the
    // built-in results page is off.
    ResultsPage: z.string().optional(),
    ResultsPageOwn: z.boolean().optional(),
    PreviewDescription: z.string(),
    PreviewPicture: z.string(),
    FooterSignature: ContentRichTextSchema.nullish(),
    LogoURL: z.string().nullish().transform(value => value ?? ""),
    FaviconURL: z.string().nullish().transform(value => value ?? ""),
    Theme: EventThemeSchema,
    // Participant countdown on “Task” and “Results”: to the start, and to the finish
    // during its last FinishCountdownMinutes.
    ShowStartCountdown: z.boolean().nullish().transform(value => value ?? true),
    ShowFinishCountdown: z.boolean().nullish().transform(value => value ?? true),
    FinishCountdownMinutes: z.number().int().min(1).max(1440).nullish().transform(value => value ?? 10),
    // before_end: the finish countdown shows during the last minutes; from_start: from the start of the current stage (of the event without stages).
    FinishCountdownMode: z.enum(["before_end", "from_start"]).catch("before_end").optional(),
});

export type PublicEventInfo = z.infer<typeof PublicEventInfoSchema>;
