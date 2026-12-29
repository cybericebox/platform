package event

import (
	"encoding/json"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"time"

	"github.com/gofrs/uuid"

	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventLabModel "github.com/cybericebox/platform/backend/internal/model/eventLab"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

type CreateEventInput struct {
	Tag           string
	Name          string
	AvailableFrom time.Time
	ArchiveAt     time.Time
	CreatedBy     uuid.UUID
	// HeadEmail names the one head of the new event: an account, or an invitation when there is none yet. The creator
	// gets no role unless they name themself. The route requires it or HeadUserID, never both.
	HeadEmail string
	// HeadUserID names the head by their account instead.
	HeadUserID uuid.UUID
	// InfrastructureAllowed nil defaults to whether Laboratory is available.
	InfrastructureAllowed *bool
	// CopyFromEventID, when set, copies the settings, theme, pages, organizers and task sets of that event (never
	// participants, teams, invitations, results, stands, the reservation or analytics).
	CopyFromEventID uuid.UUID
	// Registration is the type of the event: closed (the default of a new one), or public with approval or open. Nil on
	// a copy keeps the source's.
	Registration *eventConfigModel.Registration
}

type UpdateEventInput struct {
	Tag           string
	Name          string
	AvailableFrom time.Time
	ArchiveAt     time.Time
}

// UpdateLifecycleInput is the event-local runtime configuration: publication, closing (nil: never) and, on the first
// save, the first part. The start and the end of the event are those of its parts.
type UpdateLifecycleInput struct {
	JoinPolicy eventModel.JoinPolicy
	PublishAt  time.Time
	WithdrawAt *time.Time
	// ReadyBy left out keeps its value.
	ReadyBy OptionalTime
	// FirstPart is required while the event has no part and refused afterwards.
	FirstPart *FirstPartInput
}

// FirstPartInput is the first part of an event.
type FirstPartInput struct {
	Name     string
	OpensAt  time.Time
	ClosesAt *time.Time
	// StartMode and CountdownSeconds are the start by the button; a nil countdown is the default.
	StartMode        eventModel.StartMode
	CountdownSeconds *int
}

type ConfigureParticipantFormInput struct {
	Enabled, Required bool
	Document          eventContentModel.Document
	// RequireExisting and BlockSubmissions choose the policy of a required
	// field added while answers exist; nil keeps the previous version's.
	RequireExisting, BlockSubmissions *bool
}

// EventPageInput is a page draft from the editor. NavigationAfter is the
// navbar placement applied on publish (eventContentModel.PlaceInNavigation).
type EventPageInput struct {
	Slug            string
	Title           string
	Document        eventContentModel.Document
	Visibility      eventContentModel.PageVisibility
	Navigation      eventContentModel.PageNavigation
	NavigationAfter string
}

type SubmitParticipantFormInput struct{ Answers map[string]any }

type CreateEventFormInput struct {
	Title    string
	Enabled  bool
	Required bool
	Document eventContentModel.Document
}

type CreateEventFormAssignmentInput struct {
	Rule eventFormModel.Assignment
	// IncludeFuture: a manual or timed rule also reaches the people who come in after it was made (a rule of a signal trigger
	// always does: it fires for each person who passes its moment).
	IncludeFuture bool
	Enabled       bool
	// ForExisting: the people who have already passed the moment of a rule of a signal trigger (registered, applied, approved)
	// get it when it is made. Nil means yes; false is the wish to reach only those who come later.
	ForExisting *bool
	// BlocksEnabled: nil means by the state of the event: a requirement made while the event runs does not block until the
	// organizer switches it on (see SetEventFormAssignmentBlocks); before that it blocks from the start.
	BlocksEnabled *bool
}

type SubmitEventFormResponseInput struct {
	FormVersionID uuid.UUID
	Answers       map[string]any
}

type UpdateEventScoringProfileInput struct {
	Profile           eventModel.ScoringProfile
	ForceEventScoring bool
	// FirstSolveBonus is nil when the client keeps the saved percents.
	FirstSolveBonus *[3]int32
	// PointsByDifficulty is nil when the client keeps the saved table.
	PointsByDifficulty *eventModel.PointsTable
	// KeepMinPercent leaves the saved minimum (the client sent none).
	KeepMinPercent bool
}

type BulkUpdateChallengeScoringInput struct {
	ChallengeIDs []uuid.UUID
	Override     *eventModel.ScoringProfile
}

type ListEventsFilter struct {
	Search string
	// Statuses, OrganizerIDs: any of them; empty does not filter.
	Statuses []string
	Cursor   uuid.UUID
	Page     int
	PageSize int
	SortBy   string
	SortDir  string
	// StartFrom / StartTo bound the event start (to is exclusive); OrganizerIDs keeps the events these users manage;
	// Infrastructure is "", "true" or "false".
	StartFrom, StartTo *time.Time
	OrganizerIDs       []uuid.UUID
	Infrastructure     string
	// NeedsReservation "true": only the stand events that have not finished and have no reservation.
	NeedsReservation string
	// CopySourceFor keeps the events this person may copy.
	CopySourceFor uuid.UUID
}

// UpdateConfigInput carries the general config fields plus Participation.
// Nil leaves the format unchanged; a different value is accepted only until
// the first publication.
type UpdateConfigInput struct {
	Participation          *eventConfigModel.Participation
	Registration           eventConfigModel.Registration
	ScoreboardVisibility   eventConfigModel.Visibility
	ParticipantsVisibility eventConfigModel.Visibility
	PreviewDescription     string
	PreviewPicture         string
	MaxTeamSize            int32
	MinTeamSize            *int32
	MaxTeams               *int32
	// ConfirmedTeamsLosing is the number of ready teams the caller agreed to leave outside new size limits.
	ConfirmedTeamsLosing *int32
	// CaptainsMessage, when set, is the organiser's text sent to the captains of the teams this change leaves outside
	// the limits.
	CaptainsMessage *string
	// AllowPseudonyms nil keeps the current value (older clients omit it).
	AllowPseudonyms *bool
	// BoardView nil keeps the current value: how the participant board is drawn (list or tiles).
	BoardView *eventConfigModel.BoardView
	// Venue nil keeps the current value: online, onsite or hybrid.
	Venue *eventConfigModel.Venue
	// ShowDifficulty nil keeps the current value.
	ShowDifficulty *bool
	// ShowTags nil keeps the current value.
	ShowTags *bool
	// ShowPartNamesBeforeOpen nil keeps the current value.
	ShowPartNamesBeforeOpen *bool
	// HintChargeMode nil keeps the current value.
	HintChargeMode *eventConfigModel.HintChargeMode
	// MaxFlagAttempts left unset keeps the current value; set to null clears it (unlimited).
	MaxFlagAttempts OptionalLimit
	// TaskRevealMode nil keeps the current value; a change is accepted until the event starts.
	TaskRevealMode *eventConfigModel.TaskRevealMode
	LabPolicy      *UpdateLabPolicyInput
	// Countdown fields nil keep the current value.
	ShowStartCountdown     *bool
	ShowFinishCountdown    *bool
	FinishCountdownMinutes *int32
	// FinishCountdownMode nil keeps the current value: before_end | from_start.
	FinishCountdownMode *eventConfigModel.FinishCountdownMode
}

func (in UpdateConfigInput) toConfigInput(current eventConfigModel.EventConfig) eventConfigModel.ConfigInput {
	allowPseudonyms := current.AllowPseudonyms
	if in.AllowPseudonyms != nil {
		allowPseudonyms = *in.AllowPseudonyms
	}
	showDifficulty := current.ShowDifficulty
	if in.ShowDifficulty != nil {
		showDifficulty = *in.ShowDifficulty
	}
	showTags := current.ShowTags
	if in.ShowTags != nil {
		showTags = *in.ShowTags
	}
	hintChargeMode := current.HintChargeMode
	if in.HintChargeMode != nil {
		hintChargeMode = *in.HintChargeMode
	}
	maxFlagAttempts := in.MaxFlagAttempts.Or(current.MaxFlagAttempts)
	countdown := current.Countdown
	if in.ShowStartCountdown != nil {
		countdown.ShowStart = *in.ShowStartCountdown
	}
	if in.ShowFinishCountdown != nil {
		countdown.ShowFinish = *in.ShowFinishCountdown
	}
	if in.FinishCountdownMinutes != nil {
		countdown.FinishMinutes = *in.FinishCountdownMinutes
	}
	if in.FinishCountdownMode != nil {
		countdown.FinishMode = *in.FinishCountdownMode
	}
	return eventConfigModel.ConfigInput{
		Registration:           in.Registration,
		ScoreboardVisibility:   in.ScoreboardVisibility,
		ParticipantsVisibility: in.ParticipantsVisibility,
		PreviewDescription:     in.PreviewDescription,
		PreviewPicture:         in.PreviewPicture,
		MaxTeamSize:            in.MaxTeamSize,
		MinTeamSize:            in.MinTeamSize,
		MaxTeams:               in.MaxTeams,
		AllowPseudonyms:        allowPseudonyms,
		ShowDifficulty:         showDifficulty,
		ShowTags:               showTags,
		HintChargeMode:         hintChargeMode,
		MaxFlagAttempts:        maxFlagAttempts,
		Countdown:              countdown,
	}
}

// ListParticipantsFilter pages an event's participants, optionally narrowed
// to any of the statuses (empty means any status), a name/email/pseudonym search and
// registration answer filters.
type ListParticipantsFilter struct {
	EventID  uuid.UUID
	Statuses []participantModel.Status
	Kind     participantRepo.Kind
	Search   string
	Fields   []AnswerFilter
	Cursor   uuid.UUID
	PageSize int
	// HideEmails: the caller does not see the participants' addresses in full (a read-only moderator), so the
	// search does not match them and the columns that hold one filter and sort by it masked.
	HideEmails bool
}

// ListTeamsFilter pages an event's teams, optionally narrowed by a team name
// search, by admission (nil means any) and by team answer filters.
type ListTeamsFilter struct {
	EventID  uuid.UUID
	Search   string
	Admitted *bool
	Fields   []AnswerFilter
	Cursor   uuid.UUID
	PageSize int
}

// CreateManagedTeamInput is the moderator-owned team creation shape. The
// captain must already be an approved, unassigned participant of this event.
type CreateManagedTeamInput struct {
	Name      string
	CaptainID uuid.UUID
	Fields    map[string]any
}

type UpdateManagedTeamInput struct {
	Name   string
	Hidden bool
	// Fields nil keeps the team's extra field answers unchanged.
	Fields map[string]any
	// Unseen are the questions the organizer does not see: their stored answers stay.
	Unseen map[string]bool
}

type ListSolutionAttemptsFilter struct {
	EventID       uuid.UUID
	TeamID        *uuid.UUID
	ParticipantID *uuid.UUID
	ChallengeID   *uuid.UUID
	Correct       *bool
	FromAt, ToAt  *time.Time
	// Search is a part of a name (team, person, task) or, with SearchAnswers, of the answer.
	Search        string
	SearchAnswers bool
	Cursor        uuid.UUID
	PageSize      int
	// SortBy "" keeps the newest-first list with its id cursor; a column sorts the list and pages it with SortCursor.
	SortBy     string
	SortDesc   bool
	SortCursor string
}

type DecideSolutionAttemptInput struct {
	Decision  challengeAttemptModel.Decision
	Reason    string
	DecidedBy uuid.UUID
	// SeenDecisionID is the latest verdict the person saw when he decided (uuid.Nil: he saw none). When another verdict
	// stands now, the decision is refused with ErrAttemptAlreadyDecided. Left out (nil), nothing is checked.
	SeenDecisionID *uuid.UUID
}

type AttachExerciseInput struct {
	ExerciseVersionID uuid.UUID
	VariantMode       eventExerciseModel.VariantMode
	FixedVariantIndex *int32
}

type ReplaceEventExerciseInput struct {
	ExerciseVersionID uuid.UUID
	RecreateStands    bool
}

// UpdateEventChallengeInput: visibility is per set, not per task.
type UpdateEventChallengeInput struct {
	Points int32
	// PointsFromTable gives the task back to the event's points table; Points is then not read.
	PointsFromTable bool
	HintsEnabled    bool
	// MaxFlagAttempts left unset keeps the current override; set to null clears it (the event value applies).
	MaxFlagAttempts OptionalLimit
}

// OptionalLimit is a nullable number that tells "not sent" from "sent as null": a PUT from an older client that
// omits the field must not clear a limit.
type OptionalLimit struct {
	Set   bool
	Value *int32
}

// UnmarshalJSON marks the value as sent; null leaves Value nil.
func (o *OptionalLimit) UnmarshalJSON(data []byte) error {
	o.Set = true
	return json.Unmarshal(data, &o.Value)
}

// Or is the sent value, or fallback when the field was not sent.
func (o OptionalLimit) Or(fallback *int32) *int32 {
	if !o.Set {
		return fallback
	}
	return o.Value
}

// OptionalTime is a nullable time that tells "not sent" from "sent as null".
type OptionalTime struct {
	Set   bool
	Value *time.Time
}

// UnmarshalJSON marks the value as sent; null leaves Value nil.
func (o *OptionalTime) UnmarshalJSON(data []byte) error {
	o.Set = true
	return json.Unmarshal(data, &o.Value)
}

// HintCostInput overrides (Cost) or resets (nil) one hint's cost.
type HintCostInput struct {
	HintID uuid.UUID
	Cost   *int32
}

type SetEventManagerInput struct {
	UserID uuid.UUID
	Role   int16
}

type UpdateEventChallengeRelationsInput struct {
	PrerequisiteIDs []uuid.UUID
}

// SubmitChallengeInput keeps the transport-captured arrival timestamp separate
// from processing time so rank tie-breaks remain reproducible.
type SubmitChallengeInput struct {
	Answer string
	// Choice answers a choice or a matching task, instead of Answer.
	Choice         eventChallengeModel.Choice
	IdempotencyKey uuid.UUID
	ReceivedAt     time.Time
	// ClientIP is the client's public address (clientip.Public) or ""; kept on the attempt, never shown to staff.
	ClientIP string
}

// UpdateLabPolicyInput preserves omitted nested settings. Null clears the active limit.
type UpdateLabPolicyInput struct {
	SnapshotMode         *string
	MaxActiveLabsPerTeam OptionalLimit
	RetentionMinutes     *int32
}

func (in UpdateLabPolicyInput) Resolve(current eventLabModel.Policy) eventLabModel.Policy {
	if in.SnapshotMode != nil {
		current.SnapshotMode = *in.SnapshotMode
	}
	if in.RetentionMinutes != nil {
		current.RetentionMinutes = *in.RetentionMinutes
	}
	current.MaxActiveLabsPerTeam = in.MaxActiveLabsPerTeam.Or(current.MaxActiveLabsPerTeam)
	return current
}
