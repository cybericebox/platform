import {z} from "zod";
import {isOverloadError, parseRetryAfterSeconds} from "./retry";

// Backend full codes are informCode*10000 + objectCode*100 + detailCode.
// The UI matches on objectCode*100 + detailCode so a changed HTTP class
// (informCode) never breaks a message.
export const ApiErrorCode = {
    EventModified: 1103,
    // A published event that takes registrations keeps its main page.
    LandingRequired: 1171,
    // Another page has this address; the page changed while it was being published.
    PageExists: 1112,
    PageModified: 1125,
    RegistrationClosed: 1301,
    AlreadyParticipant: 1303,
    ParticipantFormRequired: 1309,
    InvitationRequired: 1310,
    TeamInvitationUnavailable: 1312,
    InvitationExpired: 1313,
    PseudonymsDisabled: 1314,
    PseudonymInvalid: 1315,
    PseudonymTaken: 1316,
    PseudonymLocked: 1317,
    EventFormRequired: 1318,
    ParticipantFieldNotEditable: 1320,
    ParticipantFieldsLocked: 1321,
    ParticipantAnswersInvalid: 1322,
    TeamNameInvalid: 1702,
    TeamFull: 1706,
    TeamNotFound: 1707,
    TeamExists: 1709,
    RosterLocked: 1710,
    TeamSwitchLocked: 1720,
    TeamFormed: 1721,
    TeamBelowMinimum: 1722,
    TeamSizeLocked: 1211,
    TeamSizeDropsTeams: 1230,
    EventScoringNeedsPartEnd: 21172,
    EventScoringNeedsLockedJoin: 21173,
    TeamNotFormed: 1723,
    TeamFieldsInvalid: 1712,
    TeamNotAdmitted: 1713,
    ParticipantNotApproved: 1306,
    InfrastructureUnavailable: 1401,
    ChallengeNotPublished: 1910,
    StandLabClientMissing: 2008,
    TeamFieldNotEditable: 1714,
    TeamFieldsLocked: 1715,
    ExerciseAlreadyAttached: 1803,
    ExerciseInfrastructureNotAllowed: 1808,
    ExerciseTaskHasAttempts: 1809,
    ExerciseDetachNeedsConfirm: 1810,
    ExerciseNotAvailable: 1811,
    ExerciseNoForkSource: 1812,
    // A running stage: its prepared teams' stands are recreated only on confirmation.
    ExerciseStandsRunning: 1813,
    // A big task may wait only for a big task of its own part or of a part for everybody that does not begin later: shown at the part field.
    ExerciseAfterPart: 1820,
    ResultsHidden: 1213,
    ResultsParticipantsOnly: 1214,
    ResultsNotStarted: 1215,
    // An agreement, a form or new obligatory fields come first.
    TasksClosed: 71340,
    ChallengeNotFound: 1903,
    ChallengePrerequisites: 1912,
    NothingToAnnul: 1930,
    HintCostsInvalid: 1931,
    HintNotFound: 1932,
    HintsDisabled: 1933,
    MailSMTPInvalid: 2101,
    MailSecretsKeyMissing: 2102,
    MailNotificationRequired: 2103,
    MailSettingsInvalid: 2104,
    BroadcastNotFound: 220,
    BroadcastInvalid: 221,
    BroadcastEmptyAudience: 222,
    BroadcastTemplateNotFound: 227,
    BroadcastTemplateNameTaken: 228,
    BannerNotFound: 223,
    BannerInvalid: 224,
    TemplateLinkInvalid: 225,
    AuthTooManyRequests: 428,
    // Sign-in with an organizer's code.
    EventCodeOff: 445,
    EventCodeWrong: 446,
    // An unfinished account: the event opens only after its step.
    EventStepRequired: 448,
    NameInvalidCharacters: 304,
    AnswerTooLong: 1937,
    AttemptLimitInvalid: 1938,
    AttemptLimitReached: 1939,
    // The chosen items are not those of the task any more (it was corrected meanwhile); no attempt is spent.
    AnswerInvalid: 1942,
    ImageTooManyPixels: 1004,
    ImageUnreadable: 1005,
    PresetNested: 226,
    // Event stages: opened/closed stages refuse the change (what the stage allows depends on its state).
    StageOverlap: 1145,
    StageNameExists: 1146,
    StageAnchor: 1147,
    StageClosedLocked: 1148,
    StageOpenedLocked: 1149,
    StageNotDeletable: 1150,
    // Only the last part may have no end; an event keeps one part; the only part is open to every team.
    StageEndRequired: 1166,
    StageLast: 1167,
    StageChosenTeamsSingle: 1168,
    StageClosed: 1940,
    // The organizers withdrew the question: it takes no answers and no hints.
    QuestionWithdrawn: 1966,
    // Requirements: an answer or a decision that does not fit the state, a reason that is empty or too long, and a count of people that changed since it was read.
    RequirementLocked: 1331,
    RequirementTransition: 1332,
    RequirementReasonInvalid: 1333,
    RequirementImpactChanged: 1334,
    // A delivery rule is refused: the context names the field and the reason (a closed list).
    EventFormRuleInvalid: 1335,
    // Parts of the run: the unknown teams of a part, and the change that would take teams out of an open part (needs Confirm).
    StageTeamsUnknown: 1192,
    StageTeamsConfirm: 1193,
    // The weight of a part that has begun changes the places: say so, and ask again with the confirmation.
    RatingChangesPlaces: 1195,
    // Who goes on from the rating: a reason the organizer may not give, and a rule that names neither or both of the places and the rating.
    RatingReasonForbidden: 1196,
    RatingPreviewInvalid: 1197,
    // The same idempotency key is still being processed (an answer, a Lab command): ask again shortly.
    AnswerInProgress: 1926,
    // The preview laboratory is still starting: a wait, not a failure.
    PreviewLabStarting: 2706,
    LabCommandInProgress: 2620,
} as const;

export type ApiErrorCodeValue = typeof ApiErrorCode[keyof typeof ApiErrorCode];

// The account signed in with a code and still has to give its name or accept the documents.
export const isProfileStepRequired = (error: unknown) => (error as {code?: unknown} | null | undefined)?.code === ApiErrorCode.EventStepRequired;

export function errorDetailCode(code: number | undefined): number | undefined {
    return code === undefined ? undefined : code % 10000;
}

// Seconds to wait from the Retry-After header of a 429 or an overload 503 (the header is exposed by CORS):
// whole seconds, 0 allowed, an HTTP-date too; undefined without it. Every error class keeps it as `retryAfter`
// (the port contract of api/retry.ts), so isOverloadError and the overloaded message see it.
export function readRetryAfter(response: Response): number | undefined {
    return parseRetryAfterSeconds(response.headers?.get("Retry-After") ?? null);
}

// A failure the server answered as busy or over a limit (a 429, the overload signal): the client already retried the
// GET (fetchWithOverloadRetry), so React Query must not add more tries. Not for messages: a 429 keeps its own text.
export function isOverloadOrRateLimit(error: unknown): boolean {
    return isOverloadError(error) || (error instanceof Error && (error as {status?: unknown}).status === 429);
}

// The detail code and the public context (what the server marked safe to show, e.g. the teams of a conflict) of an error answer.
export async function readApiError(response: Response): Promise<{code?: number; context?: Record<string, unknown>}> {
    const body = z.object({Status: z.object({Code: z.number(), Context: z.record(z.string(), z.unknown()).nullish()})}).safeParse(await response.json().catch(() => null));
    if (body.success) return {code: errorDetailCode(body.data.Status.Code), context: body.data.Status.Context ?? undefined};
    // The token-bucket limiter answers a bare 429 without a body.
    return {code: response.status === 429 ? ApiErrorCode.AuthTooManyRequests : undefined};
}

export async function readApiErrorCode(response: Response): Promise<number | undefined> {
    return (await readApiError(response)).code;
}

// Messages come from i18n/errorTexts, keyed by detail code.
import {apiErrorMessage} from "@/i18n/apiError";
export {apiErrorMessage, apiErrorText, overloadedMessage, waitText} from "@/i18n/apiError";

// Picture upload failures that have their own message (too many pixels, unreadable); anything else keeps the caller's text.
export function imageUploadMessage(error: unknown, fallback: string): string {
    const code = typeof error === "object" && error !== null && "code" in error ? (error as {code?: number}).code : undefined;
    return code === ApiErrorCode.ImageTooManyPixels || code === ApiErrorCode.ImageUnreadable ? apiErrorMessage(code, fallback) : fallback;
}
