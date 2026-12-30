package event

import (
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventLabModel "github.com/cybericebox/platform/backend/internal/model/eventLab"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
)

type EventView struct {
	ID                    uuid.UUID
	Tag                   string
	Name                  string
	AvailableFrom         time.Time
	ArchiveAt             time.Time
	Status                eventModel.EventStatus
	LifecycleStatus       eventModel.LifecycleStatus
	InfrastructureAllowed bool
	CreatedAt             time.Time
	UpdatedAt             time.Time
	// StartAt is the scheduled start, FinishAt the effective finish (a finish by hand included); nil while the schedule
	// is not configured; FinishAt is nil without a finish.
	StartAt, FinishAt *time.Time
	// Counts are filled in the offset (page) list only.
	Counts *EventCountsView
	// Head is the one head of the event, filled by the admin list and card; nil when it was not asked for.
	Head *EventHeadView
}

// EventHeadView is who heads an event. Assigned is false while there is none; InvitedEmail names an invitation of a head
// that waits. Inactive marks a head whose account would have been removed for inactivity.
type EventHeadView struct {
	Email, FirstName, LastName string
	Assigned, Inactive         bool
	InvitedEmail               string
}

// EventCountsView are the counters of one row of the admin events table.
type EventCountsView struct {
	Participants, Teams, StandsReady, StandsTotal int64
}

type EventManagerView struct {
	UserID    uuid.UUID
	Role      int16
	CreatedAt time.Time
}

type EventsListResult struct {
	Events     []EventView
	NextCursor uuid.UUID
	HasMore    bool
	Total      int64
}

// EventLifecycleView is the manager-facing canonical runtime state. Status is
// derived at read time and cannot be edited directly.
type EventLifecycleView struct {
	Configured bool
	JoinPolicy eventModel.JoinPolicy
	PublishAt  time.Time
	StartAt    time.Time
	FinishAt   *time.Time
	WithdrawAt *time.Time
	// ManualFinishAt: finished by hand at this moment (the scheduled FinishAt stays); nil: not.
	ManualFinishAt *time.Time
	Status         eventModel.LifecycleStatus
	// PublishHeld: the publication waits for what PublishMissing names (the codes of publication_gate.go).
	PublishHeld    bool
	PublishMissing []string
	UpdatedAt      time.Time
	Infrastructure EventInfrastructurePlan
	// The start by the button: StartAt is the real start once StartedAt is set (the plan is kept in the Planned fields).
	StartMode        eventModel.StartMode
	StartedAt        *time.Time
	PlannedStartAt   *time.Time
	PlannedFinishAt  *time.Time
	CountdownSeconds int
	// AccessFrom and AccessUntil are the window the platform gave the event: its staff reach the site inside it. Read
	// only here, the platform administrator sets them; AccessUntil is nil when the window has no planned end.
	AccessFrom  time.Time
	AccessUntil *time.Time
	ReadyBy     *time.Time
	// ReservationShortenedTo is set when saving the schedule ended the event's reservation earlier (the withdrawal is
	// before the old end): the new end, when the labs are stopped and deleted. RunningLabs is how many labs ran then.
	ReservationShortenedTo *time.Time
	RunningLabs            int32
}

type EventScoringProfileView struct {
	Profile           eventModel.ScoringProfile
	ForceEventScoring bool
	FirstSolveBonus   [3]int32
	// PointsByDifficulty is what an attached task is worth.
	PointsByDifficulty eventModel.PointsTable
	UpdatedAt          time.Time
}

func toEventLifecycleView(e eventModel.Event, now time.Time, infrastructure EventInfrastructurePlan) EventLifecycleView {
	lifecycle := e.Lifecycle
	return EventLifecycleView{
		Configured:     lifecycle.Configured,
		JoinPolicy:     lifecycle.JoinPolicy,
		PublishAt:      lifecycle.PublishAt,
		StartAt:        lifecycle.StartAt,
		FinishAt:       lifecycle.FinishAt,
		ManualFinishAt: lifecycle.ManualFinishAt,
		WithdrawAt:     lifecycle.WithdrawAt,
		Status:         lifecycle.Status(now),
		PublishHeld:    lifecycle.PublishHeld,
		PublishMissing: []string{},
		UpdatedAt:      e.UpdatedAt,
		Infrastructure: infrastructure,
		StartMode:      lifecycle.StartMode, StartedAt: lifecycle.StartedAt, PlannedStartAt: lifecycle.PlannedStartAt, PlannedFinishAt: lifecycle.PlannedFinishAt,
		CountdownSeconds: lifecycle.CountdownSeconds, ReadyBy: lifecycle.ReadyBy,
		AccessFrom: e.AvailableFrom, AccessUntil: accessUntil(e),
	}
}

// accessUntil is the planned end of the platform's window, nil without one.
func accessUntil(e eventModel.Event) *time.Time {
	if e.ArchiveAt.IsZero() {
		return nil
	}
	return &e.ArchiveAt
}

// EventTenantView is the read model ResolveEventByTag hands to its caller —
// just enough of the Event identity/window for tenant resolution. It is a
// use-case-level type (not the delivery/middleware.EventTenant bundle) so
// this package never imports a delivery package; the middleware package
// adapts it (see middleware.NewEventTenantResolver).
type EventTenantView struct {
	EventID uuid.UUID
	Tag     string
	// Public: a visitor is let in. The participants' access has started and not ended, and the event is not a closed one.
	Public bool
	// Open: the participants' access has started and not ended, whatever the type of the event.
	Open          bool
	AvailableFrom time.Time
	ArchiveAt     time.Time
}

func toEventView(e eventModel.Event, now time.Time) EventView {
	var startAt, finishAt *time.Time
	if e.Lifecycle.Configured {
		start := e.Lifecycle.StartAt
		startAt = &start
		finishAt = e.Lifecycle.EffectiveFinishAt()
	}
	return EventView{
		StartAt: startAt, FinishAt: finishAt,
		ID:                    e.ID,
		Tag:                   e.Tag,
		Name:                  e.InternalName,
		AvailableFrom:         e.AvailableFrom,
		ArchiveAt:             e.ArchiveAt,
		Status:                e.Status(now),
		LifecycleStatus:       e.Lifecycle.Status(now),
		InfrastructureAllowed: e.InfrastructureAllowed,
		CreatedAt:             e.CreatedAt,
		UpdatedAt:             e.UpdatedAt,
	}
}

// EventConfigView is the admin-facing read model for an event's config: all
// mutable settings plus the identity/optimistic-lock fields.
type EventConfigView struct {
	EventID                uuid.UUID
	Participation          *eventConfigModel.Participation
	Registration           eventConfigModel.Registration
	ScoreboardVisibility   eventConfigModel.Visibility
	ParticipantsVisibility eventConfigModel.Visibility
	PreviewDescription     string
	PreviewPicture         string
	FooterSignature        json.RawMessage
	MaxTeamSize            int32
	MinTeamSize            *int32
	MaxTeams               *int32
	AllowPseudonyms        bool
	ShowDifficulty         bool
	ShowTags               bool
	// BoardView is how the participant board is drawn: list or tiles.
	BoardView       eventConfigModel.BoardView
	Venue           eventConfigModel.Venue
	HintChargeMode  eventConfigModel.HintChargeMode
	MaxFlagAttempts *int32
	Countdown       eventConfigModel.CountdownSettings
	// ShowPartNamesBeforeOpen: see eventConfigModel.EventConfig.
	ShowPartNamesBeforeOpen bool
	TaskRevealMode          eventConfigModel.TaskRevealMode
	LabPolicy               eventLabModel.Policy
	Theme                   eventConfigModel.Theme
	StandTiming             eventStandModel.Timing
	UpdatedAt               time.Time
}

// ParticipantEventInfoView contains only capabilities available after the
// caller's event participation has been approved.
type ParticipantEventInfoView struct {
	// Staff: see JoinInfoView.
	Staff bool
	// ResultsFrozen: the results the caller may see are frozen now (the menu marks «Results»).
	ResultsFrozen bool
	// Blocking are the pages and forms that close the tasks for the caller; empty when the tasks are open. While it is
	// not empty every route with task data refuses.
	Blocking []BlockingItem
	// AgreedPages are the pages that ask for agreement and have the caller's, at their current version.
	AgreedPages         []eventContentModel.AgreedPage
	EventID             uuid.UUID
	UseVPN              bool
	CanViewResults      bool
	ResultsAvailability ResultsAvailability
	ResultsPage         ResultsPageChoice
	CanViewParticipants bool
	// Identity: RealName is the caller's profile name, DisplayName what other
	// participants see (pseudonym when allowed and set).
	Participation     *eventConfigModel.Participation
	RealName          string
	Pseudonym         *string
	DisplayName       string
	AllowPseudonyms   bool
	PseudonymEditable bool
	TeamID            *uuid.UUID
	TeamAdmitted      *bool
	MinTeamSize       int32
	MaxTeamSize       int32
	// Board presentation toggles and whether the event carries lab
	// challenges (infrastructure allowed AND an active exercise has devices).
	ShowDifficulty              bool
	HasInfrastructureChallenges bool
	HintChargeMode              eventConfigModel.HintChargeMode
	BoardView                   eventConfigModel.BoardView
}

type ParticipantFormView struct {
	// UpdatedAt is the moment this version was published: the version a client sends back in If-Match.
	UpdatedAt         time.Time
	Version           int32
	Enabled, Required bool
	Document          eventContentModel.Document
	// RequireExisting asks people who already answered to fill the required
	// fields too; BlockSubmissions also blocks their solution submissions
	// until they did. Answered counts the participants (teams) with answers,
	// filled for the manager editor.
	RequireExisting, BlockSubmissions bool
	Answered                          int64
	// SensitiveRetentionDays: see EventFormView.
	SensitiveRetentionDays int
}

// ForParticipant is the form as a participant may see it: no staff-only
// questions and no manager numbers.
func (v ParticipantFormView) ForParticipant() ParticipantFormView {
	v.Document = v.Document.WithoutStaffOnly()
	v.Answered = 0
	return v
}

type ParticipantFormAnswerView struct {
	UserID      uuid.UUID
	Name, Email string
	FormVersion int32
	Answers     map[string]any
	// ErasedAnswers: questions whose answers were removed after their retention period (the page says «deleted»).
	ErasedAnswers []string
	Document      eventContentModel.Document
	SubmittedAt   time.Time
}

type EventFormView struct {
	ID, EventID          uuid.UUID
	Title                string
	Enabled, Required    bool
	CurrentVersionID     uuid.UUID
	Version              int32
	Document             eventContentModel.Document
	CreatedAt, UpdatedAt time.Time
	// HasAnswers: somebody has answered; such a form is switched off, not deleted.
	HasAnswers bool
	// SensitiveRetentionDays is how long after the event the answers to its sensitive questions are kept; 0 when it asks none.
	SensitiveRetentionDays int
	// SensitiveAfterAcceptance: the event is permanent, so the days run from the acceptance (or from a later answer), not
	// from the end of the event. Filled for the participant.
	SensitiveAfterAcceptance bool
	// WaitingChecks is how many answers of the form wait for an organiser (a team counts once) and WaitingSince since when the
	// oldest does; both are filled in the list of forms only and left out when nothing waits.
	WaitingChecks int        `json:"WaitingChecks,omitempty"`
	WaitingSince  *time.Time `json:"WaitingSince,omitempty"`
}

type PendingEventFormView struct {
	Form          EventFormView
	FormVersionID uuid.UUID
	Presentation  eventFormModel.Presentation
	Dismissible   bool
	Gates         []eventFormModel.Capability
	CreatedAt     time.Time
	// State is pending, submitted (waits for the organizer) or returned (answer again; ReturnReason says why).
	State        eventFormModel.State
	ReturnReason string
	// DeadlineAt is when it should be done (nil: none); BlocksNow says it holds back what its gates name at this moment;
	// Overdue says the deadline has passed.
	DeadlineAt *time.Time
	BlocksNow  bool
	Overdue    bool
}

type EventFormAnswerView struct {
	UserID        uuid.UUID
	Name, Email   string
	FormVersionID uuid.UUID
	Version       int32
	Answers       map[string]any
	// ErasedAnswers: questions whose answers were removed after their retention period (the page says «deleted»).
	ErasedAnswers []string
	Document      eventContentModel.Document
	SubmittedAt   time.Time
	// TeamID is the team an answer to a requirement of a team stands for; nil for the answer of a person. Every answer a person
	// wrote is listed, one row per team they answered for.
	TeamID *uuid.UUID `json:"TeamID,omitempty"`
}

type EventFormDeliveryView struct {
	FormVersionID uuid.UUID
	UserID        uuid.UUID
	AssignmentID  uuid.UUID
	Presentation  eventFormModel.Presentation
	Dismissible   bool
	Gates         []eventFormModel.Capability
	CompletedAt   *time.Time
	CreatedAt     time.Time
	// State is where the delivery stands; the reasons are the organizer's words to this person.
	State                             eventFormModel.State
	SubmittedAt, ReviewedAt, WaivedAt *time.Time
	ReviewedBy, WaivedBy              *uuid.UUID
	ReturnReason, WaiveReason         string
	// DeadlineAt and Overdue come from the assignment of the delivery.
	DeadlineAt *time.Time
	Overdue    bool
	// AnsweredBy is who answered; for a requirement of a team, the member whose answer is the team's.
	AnsweredBy *uuid.UUID
	// TeamID and Members are set for a requirement of a team: the list has one row per team, not per member.
	TeamID  *uuid.UUID
	Members int
}

// EventContentView is the renderer-neutral response for landing and static
// event pages. Values stay typed so the client owns localisation and live
// countdown rendering.
type EventContentView struct {
	Landing eventContentModel.Document
	// LandingDraft is the saved, unpublished landing; nil when none.
	LandingDraft *eventContentModel.Document
	Live         eventContentModel.LiveLayout
	Variables    map[string]any
	// ValuesAt gives the variables as they are at another moment of the event clock, and Boundaries the known moments
	// ahead at which its state changes: what a public answer holds back and when it comes.
	ValuesAt   func(time.Time) map[string]any
	Boundaries []time.Time
}

// EventPageView: the top-level fields are the published version (for a page
// never published, its current content). Draft holds unpublished changes;
// PublishedAt is nil until the first publish.
type EventPageView struct {
	ID              uuid.UUID
	Slug            string
	Title           string
	Document        eventContentModel.Document
	Visibility      eventContentModel.PageVisibility
	Navigation      eventContentModel.PageNavigation
	NavigationOrder int32
	Draft           *eventContentModel.PageDraft
	PublishedAt     *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
	// Gate is what the page blocks until it is confirmed; nil when it blocks nothing. Set only on the organizer's reads.
	Gate *PageGateView
}

func toEventConfigView(c eventConfigModel.EventConfig) EventConfigView {
	return EventConfigView{
		EventID:                 c.EventID,
		Participation:           c.Participation,
		Registration:            c.Registration,
		ScoreboardVisibility:    c.ScoreboardVisibility,
		ParticipantsVisibility:  c.ParticipantsVisibility,
		PreviewDescription:      c.PreviewDescription,
		PreviewPicture:          c.PreviewPicture,
		FooterSignature:         c.FooterSignature,
		MaxTeamSize:             c.MaxTeamSize,
		MinTeamSize:             c.MinTeamSize,
		MaxTeams:                c.MaxTeams,
		AllowPseudonyms:         c.AllowPseudonyms,
		ShowDifficulty:          c.ShowDifficulty,
		ShowTags:                c.ShowTags,
		BoardView:               c.BoardView,
		HintChargeMode:          c.HintChargeMode,
		MaxFlagAttempts:         c.MaxFlagAttempts,
		Countdown:               c.Countdown,
		ShowPartNamesBeforeOpen: c.ShowPartNamesBeforeOpen,
		Venue:                   c.Venue.OrDefault(),
		TaskRevealMode:          c.TaskRevealMode,
		LabPolicy:               c.EffectiveLabPolicy(),
		Theme:                   c.Theme,
		StandTiming:             c.StandTiming,
		UpdatedAt:               c.UpdatedAt,
	}
}

// EventInfoView is the participant-facing composition of the canonical event
// lifecycle and participant-visible settings — the "info" view a participant
// sees before/around an event. The legacy tenancy window stays internal to
// tenant routing and must not drive the participant clock.
type EventInfoView struct {
	EventID              uuid.UUID
	Tag                  string
	Name                 string
	StartTime            time.Time
	FinishTime           *time.Time
	Status               eventModel.LifecycleStatus
	Participation        *eventConfigModel.Participation
	Registration         eventConfigModel.Registration
	ScoreboardVisibility eventConfigModel.Visibility
	// RegistrationOpen says one may register right now: the registration is not closed and the join policy lets in.
	RegistrationOpen bool
	// PublishTime is when the event appeared: the wait before the start is counted from it.
	PublishTime time.Time
	// ResultsAvailability is the guest view (no manager or participant
	// rights); approved participants read theirs from ParticipantEventInfoView.
	ResultsAvailability ResultsAvailability
	// ResultsPage says which results page the menu shows to a guest.
	ResultsPage            ResultsPageChoice
	ParticipantsVisibility eventConfigModel.Visibility
	PreviewDescription     string
	PreviewPicture         string
	FooterSignature        json.RawMessage
	LogoURL                string
	FaviconURL             string
	Infrastructure         EventInfrastructurePlan
	Theme                  eventConfigModel.Theme
	// Countdown is the participant countdown policy for the challenges and
	// results pages.
	Countdown eventConfigModel.CountdownSettings
}

func toEventInfoView(e eventModel.Event, now time.Time, c eventConfigModel.EventConfig, infrastructure EventInfrastructurePlan) EventInfoView {
	return EventInfoView{
		EventID:                e.ID,
		Tag:                    e.Tag,
		Name:                   e.Name,
		StartTime:              e.Lifecycle.StartAt,
		FinishTime:             e.Lifecycle.EffectiveFinishAt(),
		Status:                 e.Lifecycle.Status(now),
		Participation:          c.Participation,
		Registration:           c.Registration,
		ScoreboardVisibility:   c.ScoreboardVisibility,
		PublishTime:            e.Lifecycle.PublishAt,
		RegistrationOpen:       c.Registration != eventConfigModel.RegistrationClose && e.Lifecycle.RegistrationOpen(now),
		ResultsAvailability:    decideResultsAvailability(c.ScoreboardVisibility, e.Lifecycle.HasStarted(now), false, false),
		ParticipantsVisibility: c.ParticipantsVisibility,
		PreviewDescription:     c.PreviewDescription,
		PreviewPicture:         c.PreviewPicture,
		FooterSignature:        c.FooterSignature,
		Infrastructure:         infrastructure,
		Theme:                  c.Theme,
		Countdown:              c.Countdown,
	}
}

// JoinInfoView reports a user's participation status for an event: the
// status alone is enough for the client to render "not joined" / "pending" /
// "approved" / "rejected".
type JoinInfoView struct {
	Status          participantModel.Status
	Invited         bool
	InvitedTeamName string
	InvitedTeamID   *uuid.UUID
	TeamUnavailable bool
	// InvitationExpired: the registration window (or, for a team invitation,
	// the roster) closed before the invitation was accepted.
	InvitationExpired bool
	// InvitationAwaitingPublication: the invitation is pending, the event is
	// not published yet and the join period will be open at publication; it
	// cannot be accepted before then. InvitationExpired is false.
	InvitationAwaitingPublication bool
	// CanWithdraw: an organizer added the caller and they have not answered yet, so they may give the place up.
	CanWithdraw bool
	// TeamID is the caller's current team (internal: not part of join info DTO).
	TeamID *uuid.UUID
	// Participation is the computed «what can this viewer do now» block the
	// event site renders instead of re-deriving the rules from dates.
	// Set by GetJoinInfo only.
	Participation *ParticipationState
	// Staff: the caller is an organiser who is here as a member of the hidden team of the organisers.
	Staff bool

	// unconfirmed: approved and never confirmed (see markConfirmed).
	unconfirmed bool
	teamCaptain bool
	teamFormed  bool
	teamMembers int32
}

// OwnTeamView is the participant-facing representation of the caller's
// current competing unit. The join code is intentionally included only for a
// member of that team; list/scoreboard views use a separate public shape.
type OwnTeamView struct {
	ID   uuid.UUID
	Name string
	// JoinCode and JoinCodeExpiresAt are filled for the captain only.
	JoinCode          string
	JoinCodeExpiresAt *time.Time
	CaptainID         uuid.UUID
	MemberCount       int32
	ExtraFields       map[string]any
	// ErasedFields: team questions whose answers were removed after their retention period.
	ErasedFields []string
	Role         participantModel.TeamRole
	Admitted     bool
	MinTeamSize  int32
	MaxTeamSize  int32
	// MissingFields lists the required team fields still unfilled (the
	// organizer asked every team for them); BlockingFields: solutions cannot
	// be submitted until they are.
	MissingFields  []string
	BlockingFields bool
	// Formed and FormedAt: the roster is closed for good; tasks open then.
	Formed   bool
	FormedAt *time.Time
	// Notice is one neutral line when the jury suspended or excluded the team; empty otherwise. Only the team sees it.
	Notice string
	// CanAppeal: the latest decision about the team can be appealed now (the rule of sending an appeal), so the page shows the button.
	CanAppeal bool
}

type TeamView struct {
	ID                 uuid.UUID
	Name               string
	CaptainID          uuid.UUID
	Hidden             bool
	MemberCount        int32
	ExtraFields        map[string]any
	ErasedFields       []string
	FieldsMissing      int32 // required team fields left unfilled
	CreatedAt          time.Time
	Members            []TeamMemberView
	PendingInvitations []TeamInvitationView
	Admitted           bool
	AdmittedManually   bool
	MinTeamSize        int32
	// CaptainPending: the captain is an invitee who has not accepted yet.
	CaptainPending bool
	// FormedAt is when the roster closed for good (the start for events without
	// late join); Formed is false while the team is still open.
	FormedAt *time.Time
	Formed   bool
	// Standing: "suspended" or "excluded" when the jury decided so; for organisers only.
	Standing string
}

// TeamProfileView is the organizer's read-only team profile.
type TeamProfileView struct {
	Team    TeamView
	Results *ManageResultsTeamView
}

// TeamMemberView is the moderator view of a member: real name and pseudonym.
type TeamMemberView struct {
	UserID    uuid.UUID
	Name      string
	Email     string
	Pseudonym *string
	Role      participantModel.TeamRole
	// LastSeenAt is the last request on the event, LastLabAt the last
	// laboratory access over the VPN or the proxy; nil when never.
	LastSeenAt *time.Time
	LastLabAt  *time.Time
}

type TeamInvitationView struct {
	UserID           uuid.UUID
	Name             string
	Email            string
	CreatedAt        time.Time
	InvitationSentAt *time.Time
	// InvitationExpired: the invitation can no longer be accepted by the person (the join period is over).
	// InvitationAwaitingPublication: the event is not published yet and the invitation becomes acceptable at
	// publication; it is not expired.
	InvitationExpired             bool
	InvitationAwaitingPublication bool
}

type TeamsListResult struct {
	Teams      []TeamView
	NextCursor uuid.UUID
	HasMore    bool
	Total      int64
}

type EventExerciseView struct {
	// AttachedBy is who connected the module (nil: unknown). AccessLost: they may no longer use it, so the attachment
	// keeps working but they cannot update or copy it.
	AttachedBy        *uuid.UUID
	AttachedByName    string
	AccessLost        bool
	ID                uuid.UUID
	ExerciseID        uuid.UUID
	ExerciseName      string
	ExerciseVersionID uuid.UUID
	VariantMode       eventExerciseModel.VariantMode
	FixedVariantIndex *int32
	Revision          int32
	Status            eventExerciseModel.Status
	ReplacesID        *uuid.UUID
	SupersededAt      *time.Time
	DetachedAt        *time.Time
	CreatedAt         time.Time
	// StageID is the stage the set belongs to; nil lives for the whole event.
	StageID *uuid.UUID
	// SortOrder, OpenMode, OpenAt, CloseAt and After are the place of the big task in the event (see
	// eventExerciseModel.Placement); After lists the big tasks it comes after.
	SortOrder int32
	OpenMode  eventExerciseModel.OpenMode
	OpenAt    *time.Time
	CloseAt   *time.Time
	// OpenAfterSeconds and CloseAfterSeconds are the relative times of the setting; ShownAt is when the module shows
	// as it counts now (nil: not known).
	OpenAfterSeconds  *int32
	CloseAfterSeconds *int32
	ShownBeforeOpen   bool
	KeptAfterClose    *bool
	ShownAt           *time.Time
	// OpenedAt is when the button was pressed (a big task that opens by the button); nil until then.
	OpenedAt *time.Time
	After    []uuid.UUID
	// Narrative is the cover and the story of the pinned version (never its solution text); empty outside the manage list.
	Narrative exerciseModel.Narrative

	// W4: catalog versions and ownership (manage list).
	Scope string // catalog | event
	// Cover is the generated cover of the module, the one a participant gets; nil outside the manage list.
	Cover *coverModel.Cover
	// Tags: the exercise's categories (catalog tags); empty outside the manage list.
	Tags                []string
	VersionNumber       int32 // ordinal of the pinned version among published ones
	LatestVersionID     *uuid.UUID
	LatestVersionNumber int32
	UpdateAvailable     bool
	Fork                *EventExerciseForkView
	Infrastructure      bool
	// UsesConsole: some device of the pinned version has a terminal access entry (a console in the browser). A console is
	// not meant for events; nothing bans it, the organizer sees it here.
	UsesConsole    bool
	VariantCount   int32
	ChallengeCount int32
	PublishedCount int32
	HasAttempts    bool
	// Resources is the total of the pinned version: the least and the most it needs over its variants (equal for
	// one variant); planning reserves the largest. ResourceHeavy: an approved elevation holds a device above the
	// platform frame (a badge in the task picker and list). NoAgentFits: no agent that is used can run it; it
	// never names an agent.
	Resources     resourcesModel.Range
	ResourceHeavy bool
	NoAgentFits   bool
	// FlagsRepeat: two teams may get the same flag of the set; nil when they cannot.
	FlagsRepeat *FlagsRepeatView
	// The pinned version (not the catalog's latest): the average difficulty (nil: none), the subtask count (nil: no
	// variant) and the subtask names (of the fixed variant of a fixed attachment, else of the first).
	AvgDifficulty *float64
	TaskCount     *int
	TaskNames     []string
}

// Why a flag pool may repeat between teams.
const (
	FlagsRepeatLimit    = "limit"    // the pool is smaller than the team limit
	FlagsRepeatTeams    = "teams"    // the pool is smaller than the teams that exist now (no limit)
	FlagsRepeatRepeated = "repeated" // every flag of the pool was given and flags repeat
)

// FlagsRepeatView: the smallest flag pool of a set (Flags) against the teams that draw from it (Teams: the
// team limit, or the teams that exist now with the moderators team), and why it may repeat (Reason).
type FlagsRepeatView struct {
	Flags  int64
	Teams  int
	Reason string
}

// EventExerciseForkView describes the catalog source of an event fork.
type EventExerciseForkView struct {
	SourceExerciseID          uuid.UUID
	SourceExerciseName        string
	SourceVersionID           *uuid.UUID
	SourceVersionNumber       int32
	SourceLatestVersionID     *uuid.UUID
	SourceLatestVersionNumber int32
	SourceUpdateAvailable     bool
}

// EventCatalogItem is one published exercise an event may attach.
type EventCatalogItem struct {
	ID                 uuid.UUID
	Name               string
	Description        string
	Tags               []string
	Scope              string
	PublishedVersionID uuid.UUID
	Infrastructure     bool
	Fit                string
	WithoutFlag        int
	StateTask          string
	UsesConsole        bool
	Attached           bool
	// Resources is the total of the published version (min and max over its variants); ResourceHeavy: an
	// approved elevation holds a device above the platform frame.
	Resources     resourcesModel.Range
	ResourceHeavy bool
	// The published version's first variant: the average difficulty (1 elementary … 5 expert; nil: none), the
	// subtask count (nil: no variant) and the subtask names in order (what the preview shows anyway).
	AvgDifficulty *float64
	TaskCount     *int
	TaskNames     []string
	// MatchedCount: the exercises matching the filters (the list stops at 100); AvailableCount: all the event may
	// attach, unfiltered.
	MatchedCount   int
	AvailableCount int
	// ShownCount, LastShownAt: the other events that already showed the module; ShownEventNames: those of them the
	// caller is in the team of.
	ShownCount      int
	LastShownAt     *time.Time
	ShownEventNames []string
}

// EventCatalogFilter narrows the catalog an event may attach. Every field is optional and they combine by AND.
type EventCatalogFilter struct {
	Search string
	// Infrastructure: yes or no (with or without a lab topology).
	Infrastructure string
	// Fit: competition, not_for_events or "".
	Fit string
	// Tags: any of them.
	Tags []string
	// Difficulties: any of these levels of the rounded average difficulty, or "none" for sets without one.
	Difficulties []string
	// Attached: yes (already used by the event) or no.
	Attached string
	// Viewer: the caller, whose events are named in ShownEventNames.
	Viewer uuid.UUID
}

// EventCatalogTag is a tag of the event's attachable exercises with how many
// of them carry it.
type EventCatalogTag struct {
	Tag           string
	ExerciseCount int64
}

// ChallengeHintView is a hint as moderators see it on the board settings.
// Cost is the event's price (0 when unset); Overridden says a price is set.
type ChallengeHintView struct {
	ID         uuid.UUID
	Text       string
	Level      string
	Cost       int32
	Overridden bool
}

// HintUnlockView is one team's unlock of one hint (moderators).
type HintUnlockView struct {
	TeamID           uuid.UUID
	TeamName         string
	EventChallengeID uuid.UUID
	ChallengeName    string
	HintID           uuid.UUID
	HintIndex        int
	UnlockedBy       *uuid.UUID
	UnlockedByName   string
	UnlockedAt       time.Time
	Cost             int32
}

// OwnHintView is a hint on the participant board: its text only once the team
// unlocked it.
type OwnHintView struct {
	ID             uuid.UUID
	Level          string
	Cost           int32
	Unlocked       bool
	Content        *string
	UnlockedAt     *time.Time
	UnlockedByName string
}

type EventChallengeView struct {
	ID              uuid.UUID
	TaskID          uuid.UUID
	PrerequisiteIDs []uuid.UUID
	Order           int32
	// Points is what the task is worth: the maximum of a task that scores dynamically.
	Points int32
	// PointsManual: Points was set by hand and the event's table leaves it.
	PointsManual    bool
	ScoringOverride *eventModel.ScoringProfile
	HintsEnabled    bool
	// MaxFlagAttempts is the task's own limit; nil uses the event's.
	MaxFlagAttempts *int32
	Published       bool
	Availability    ChallengeAvailability
	Snapshot        json.RawMessage
	Hints           []ChallengeHintView
}

// ChallengeAvailability is a moderator-only aggregate. Published answers
// whether the board is configured; these counters answer whether each team's
// actual instance is still preparing, ready, available, or failed.
type ChallengeAvailability struct {
	Preparing int64
	Ready     int64
	Available int64
	Failed    int64
	Total     int64
}

// SubmitChallengeResult intentionally exposes only the participant-safe
// outcome; the expected flag remains exclusively in TeamChallenge storage.
type SubmitChallengeResult struct {
	Lab        *ParticipantLabView
	Correct    bool
	FirstSolve bool
	// taskHidden: the refusal was of a task not shown to the team, told as a missing one.
	taskHidden bool
}

type OwnChallengeView struct {
	EventExerciseID      uuid.UUID
	Lab                  *ParticipantLabView
	ID, EventChallengeID uuid.UUID
	// Snapshot is reduced to name and difficulty while Locked.
	Snapshot         json.RawMessage
	Readiness        teamChallengeModel.Readiness
	SolvedAt         *time.Time
	Points           int32
	Order            int32
	ModuleName       string
	ContentUpdatedAt *time.Time
	Infrastructure   bool
	HintsEnabled     bool
	// MaxAttempts is the effective limit of wrong flag submissions for the team and AttemptsLeft what remains of
	// it; both nil when unlimited or already solved.
	MaxAttempts, AttemptsLeft *int32
	// AttemptsUsed is the wrong flag submissions made so far on a limited task; nil below the normal team detail.
	AttemptsUsed *int32
	// Locked: some prerequisite is not solved by the team (never on the
	// moderators board).
	Locked        bool
	Prerequisites []ChallengePrerequisiteView
	// Files is empty while Locked.
	Files []ChallengeFileView
	// ContentFiles are the files of the file blocks of a theory task: downloadable like attachments, but the page
	// draws them inside the content, so they are not listed in Files.
	ContentFiles []ChallengeFileView
	// Read: the participant marked this theory task as read.
	Read bool
	// Media are the pictures and films a theory task shows inside the page; empty while Locked.
	Media []uuid.UUID
	// Withdrawn: the question was withdrawn by the organizers: its text stays readable and it takes no answers or hints.
	Withdrawn bool
	// SolveCount is nil when event results are not available to the caller.
	SolveCount *int64
	// LastAnswer is the own team's newest answer to the task; nil when the event hides it or there is none.
	LastAnswer *LastAnswerView
	// Hints (when hints are enabled for the challenge): texts only once
	// unlocked; the moderators board shows every text.
	Hints []OwnHintView
	// HintCostTotal is what the team paid for this challenge's hints.
	HintCostTotal int32
	// BoardPublished is the board publication (meaningful on the moderators
	// board, always true on the participant board).
	BoardPublished bool
	// StageID is the stage of the task's set, nil for a whole-event set. Closed: the stage closed
	// (visible, no submissions, hints or lab).
	StageID *uuid.UUID
	Closed  bool
	// AwardedPoints, HintPenalty and SolvedBy are set only on a solved task (nil otherwise): the points the team
	// holds for it now (after the hint penalty), the hint cost charged to the solve and the
	// member who submitted the accepted answer.
	AwardedPoints, HintPenalty *int32
	// FirstSolveBonus is the part of AwardedPoints for being among the first three solves; zero without one.
	FirstSolveBonus int32
	SolvedBy        *SolverView
}

// SolverView is the team member who solved a task.
type SolverView struct {
	UserID uuid.UUID
	Name   string
}

// BoardStageView is an opened stage on the participant board (an upcoming stage is never sent).
type BoardStageView struct {
	ID       uuid.UUID
	Name     string
	OpensAt  time.Time
	ClosesAt *time.Time
	State    eventModel.StageState
}

// CurrentStageView is the stage that is open now. EndsAt is set while its own closing countdown is visible,
// according to the event's countdown mode and minutes. This applies to every stage.
type CurrentStageView struct {
	ID      uuid.UUID
	Name    string
	OpensAt time.Time
	EndsAt  *time.Time
	// Last marks the final stage in time order; its closing does not finish the event.
	Last bool
}

// OwnBoardView is the participant board with its stage context. The client refetches at NextChangeAt and counts
// down against ServerNow, so it holds no stage logic of its own.
type OwnBoardView struct {
	Challenges []OwnChallengeView
	Stages     []BoardStageView
	ServerNow  time.Time
	// CurrentStage is nil outside a stage (no stages, a break, before the first one).
	CurrentStage *CurrentStageView
	// NextOpensAt is the start of the next stage, only during a break.
	NextOpensAt *time.Time
	// NextPartPending: a break with another part still to come, also one started by the button, which has no promised start.
	NextPartPending bool
	// NextChangeAt is the nearest stage boundary after ServerNow.
	NextChangeAt *time.Time
	// Blocking lists the pages and forms the person has to confirm before something opens (the tasks or the
	// team); empty when nothing is left. While one of them blocks the tasks, Challenges is empty.
	Blocking []BlockingItem
	// BigTasks are the big tasks in the order of the screen, each with the state and the reason the one rule of task
	// access gives it; a closed one lists no question and gives nothing of its text away.
	BigTasks []BigTaskView
	// Countdown is set between the press of a part's button and T0; Waiting: a part is open and the team is not in it.
	Countdown *BoardCountdownView
	Waiting   bool
}

// BoardCountdownView is the countdown to the start of a part: the moment and nothing else.
type BoardCountdownView struct {
	StartsAt time.Time
}

type ChallengePrerequisiteView struct {
	EventChallengeID uuid.UUID
	Name             string
	Solved           bool
}

type ChallengeFileView struct {
	FileID uuid.UUID
	Name   string
	Size   int64
}

// ChallengeSolveView is one team's solve of a board challenge; TeamName is
// the public scoreboard name.
type ChallengeSolveView struct {
	TeamName string
	// NameHidden: the participant's real name was withheld from this viewer (TeamName is empty).
	NameHidden bool
	SolvedAt   time.Time
	Own        bool
	// Hidden: the row is the hidden team of the organisers, shown to its members only.
	Hidden bool
	// FirstBlood marks the earliest solve among the visible teams.
	FirstBlood bool
}

// ChallengeSolvesPage is one keyset page of the solvers list. Next is the id
// of the last solve on the page (the cursor of the following page) when
// HasMore is set. Total counts the solves the caller may see.
type ChallengeSolvesPage struct {
	Items   []ChallengeSolveView
	HasMore bool
	Next    uuid.UUID
	Total   int64
	// Frozen applies to the whole list and count, including the caller's team.
	Frozen bool
	// Visibility is what this caller may learn about solves: names, count (Items stay empty) or hidden (Items empty, Total 0).
	Visibility eventConfigModel.SolvesVisibility
	// HiddenFromParticipants: an organiser reads names participants are not shown.
	HiddenFromParticipants bool
}

// LastAnswerView is the own team's newest answer to a task.
type LastAnswerView struct {
	Answer  string
	Correct bool
	At      time.Time
	ByName  string
}

// TeamRosterMemberView is one member of the caller's team; DisplayName is the
// participant public name (pseudonym when allowed and set).
type TeamRosterMemberView struct {
	// UserID is uuid.Nil for other people when the caller is not the captain.
	UserID      uuid.UUID
	DisplayName string
	Role        participantModel.TeamRole
	Own         bool
	// Pending marks an invitee who has not accepted the team invitation yet.
	Pending bool
}

// OwnParticipantAnswersView is the caller's registration answers with the
// latest participant form and whether they can still be edited.
type OwnParticipantAnswersView struct {
	Form    ParticipantFormView
	Answers map[string]any
	// ErasedAnswers: questions whose answers were removed after their retention period (the page says «deleted»).
	ErasedAnswers []string
	Editable      bool
	// Missing lists the required fields the caller must still fill (the
	// organizer asked everyone for them); Blocking: solutions cannot be
	// submitted until they do.
	Missing  []string
	Blocking bool
}

type ScoreboardEntryView struct {
	Rank     int32
	TeamID   uuid.UUID
	TeamName string
	// NameIsReal: TeamName is a participant's real name; NameHidden: it was withheld from this viewer (TeamName is empty).
	NameIsReal  bool
	NameHidden  bool
	Points      int64
	Solved      int64
	LastSolveAt *time.Time
	// TaskDone: the questions this team solved in every big task of ResultsSnapshotView.BigTasks, in the same order; nil
	// unless a table shows the progress columns.
	TaskDone []int32
}

// BigTaskResultView is a big task of the progress columns: how many questions it has and the team that finished it first.
type BigTaskResultView struct {
	ID    uuid.UUID
	Name  string
	Total int32
	// FirstTeamID is the team that solved the last of its questions first; nil while no team did, or when that team is
	// not among the rows shown.
	FirstTeamID *uuid.UUID
}

type OwnScoreTimelineEntryView struct {
	EventChallengeID uuid.UUID
	Points           int32
	SolvedAt         time.Time
}

// IsSolve tells a solve from the penalty of a hint in the balance mode (negative points).
func (v OwnScoreTimelineEntryView) IsSolve() bool { return v.Points >= 0 }

type EventScoreTimelineEntryView struct {
	EventTeamID      uuid.UUID
	EventChallengeID uuid.UUID
	ChallengeName    string
	Points           int32
	SolvedAt         time.Time
}

// IsSolve is OwnScoreTimelineEntryView.IsSolve for a line of the event's timeline.
func (v EventScoreTimelineEntryView) IsSolve() bool { return v.Points >= 0 }

// ResultsFactsView: how many solves, how many tasks are solved, the first solve.
type ResultsFactsView struct {
	Solves      int
	SolvedTasks int
	FirstSolve  *EventScoreTimelineEntryView
}

type ResultsSnapshotView struct {
	// HiddenFromParticipants: an organiser reads a table participants are not shown.
	HiddenFromParticipants bool
	Revision               int64
	GeneratedAt            time.Time
	Scoreboard             []ScoreboardEntryView
	Timeline               []EventScoreTimelineEntryView
	// TotalTeams counts the ranked teams before the page row limit.
	TotalTeams int
	// Tasks counts the published tasks, for the live screen facts only
	// (view=live); the results page leaves it nil.
	Tasks *int64
	// MaxPoints sums the top value of every published task, alongside Tasks
	// (view=live only).
	MaxPoints *int64
	// Facts are ready numbers about the solves for a reader who gets no
	// solve list (a screen or a results block whose facts show them).
	Facts *ResultsFactsView
	// BigTasks are the big tasks of the progress columns of a table (rows carry TaskDone); nil otherwise.
	BigTasks []BigTaskResultView
	// Scene is the event state the cut was made for (a screen shows its own
	// screen per state); empty for a reader who is not cut.
	Scene   string
	Freeze  ResultsFreezeView
	Display ResultsDisplayView
	// Rating is the overall rating of the event; nil while no part counts.
	Rating *ResultsRatingView
}

// ResultsFreezeView is the scoreboard freeze state. Applied tells whether the
// data returned to this viewer is the frozen table.
type ResultsFreezeView struct {
	Enabled     bool
	FrozenAt    *time.Time
	FinishAt    *time.Time
	OpenedAt    *time.Time
	Active      bool
	Applied     bool
	BannerText  string
	BannerLevel siteBannerModel.Level
}

// ResultsDisplayView is what this viewer is shown (see participantVisibility): clients hide what they get no data for.
type ResultsDisplayView struct {
	SolvesVisibility eventConfigModel.SolvesVisibility
}

// ResultsSettingsView is the moderator "results settings" read model.
type ResultsSettingsView struct {
	// UpdatedAt is the version of the event settings these belong to (the ETag of the response).
	UpdatedAt            time.Time
	ScoreboardVisibility eventConfigModel.Visibility
	FreezeEnabled        bool
	FreezeStartMode      eventConfigModel.FreezeStartMode
	FreezeMinutes        int32
	FreezeAt             *time.Time
	FreezeEndMode        eventConfigModel.FreezeEndMode
	FreezeBannerText     string
	FreezeBannerLevel    siteBannerModel.Level
	LiveFreeze           bool
	OpenedAt             *time.Time
	Freeze               ResultsFreezeView
	// NoticeSentAt: when the organizers sent the notice "the results are published"; nil: not sent. NoticeRecipients is
	// how many people it reaches, by the rules of its delivery.
	NoticeSentAt     *time.Time
	NoticeRecipients int
	// The participant visibility settings (applied to participants at once; staff and the live screen see everything).
	SolvesVisibility eventConfigModel.SolvesVisibility
	ShowLastAnswer   bool
}

// ManageResultsView is the moderators' own live results: every team except
// the moderators team, hidden and not admitted ones marked and unranked.
type ManageResultsView struct {
	Revision    int64
	GeneratedAt time.Time
	Freeze      ResultsFreezeView
	// ParticipantsSee: the participants read the board now (the event runs or
	// finished and its results are not hidden).
	ParticipantsSee bool
	Counts          ManageResultsCountsView
	Teams           []ManageResultsTeamView
}

type ManageResultsCountsView struct {
	Ranked, Hidden, NotAdmitted int
}

type ManageResultsTeamView struct {
	Rank                         *int32
	TeamID                       uuid.UUID
	Name, RealName               string
	Pseudonym                    *string
	Individual, Hidden, Admitted bool
	// Moderators marks the always hidden team of the event managers; it has no
	// name of its own and is presented by the client.
	Moderators     bool
	Points, Solved int64
	LastSolveAt    *time.Time
	// Hints opened and the points they cost the team.
	Hints, HintPoints int64
	Solves            []ManageResultsSolveView
}

// ManageResultsSolveView is one solved challenge of a team, in solve order.
type ManageResultsSolveView struct {
	ChallengeID   uuid.UUID
	ChallengeName string
	Points        int32
	SolvedAt      time.Time
	FirstBlood    bool
}

// AnnulSolveView reports how many accepted attempts an annulment rejected.
type AnnulSolveView struct {
	TeamID, ChallengeID uuid.UUID
	Rejected            int
	// AttemptIDs are the attempts the annulment rejected (a revision of a fair play decision gives them back).
	AttemptIDs []uuid.UUID
}

// SolutionAttemptsStampView changes whenever an attempt or a decision is
// added to the event's journal.
type SolutionAttemptsStampView struct {
	Attempts, Decisions, HintUnlocks int64
}

// OwnResultsView is the private, session-scoped results read model. It stays
// separate from the event-wide scoreboard so future chart/timeline endpoints
// can evolve independently.
type OwnResultsView struct {
	Entry    ScoreboardEntryView
	Timeline []OwnScoreTimelineEntryView
}

type OwnTeamResultsView struct {
	Entry    ScoreboardEntryView
	Timeline []OwnScoreTimelineEntryView
}

// ParticipantView is the moderation-facing read model for a single
// participation row.
type ParticipantView struct {
	UserID           uuid.UUID
	Name             string
	Email            string
	Pseudonym        *string
	DisplayName      string
	TeamID           *uuid.UUID
	TeamName         string
	Hidden           bool
	Invited          bool
	InvitedToTeam    bool
	InvitedTeamID    *uuid.UUID
	InvitedTeamName  string
	InvitationSentAt *time.Time
	// ConfirmedAt: when the person agreed with the rules (or first came in); nil for an added person not answered yet.
	ConfirmedAt       *time.Time
	InvitationExpired bool
	// InvitationAwaitingPublication: see JoinInfoView.
	InvitationAwaitingPublication bool
	Status                        participantModel.Status
	CreatedAt                     time.Time
	DecidedAt                     *time.Time
	Answers                       map[string]any
	// ErasedAnswers: questions whose answers were removed after their retention period (the page says «deleted»).
	ErasedAnswers []string
	// FieldsMissing is how many required registration fields are unfilled.
	FieldsMissing int32
	// InvitationMail is what became of the mail of a pending invitation: none, waiting, accepted, deferred, failed or unknown
	// ("" for a row that is not a pending invitation). "accepted" means our mail server took it, not that it was read or
	// reached the mailbox: no delivery or bounce notice is read.
	InvitationMail string
	// Captain: a member who is the captain of the team.
	Captain bool
	// LastSeenAt is the last request on the event, LastLabAt the last
	// laboratory access over the VPN or the proxy; nil when never.
	LastSeenAt *time.Time
	LastLabAt  *time.Time
}

// ParticipantCountsView feeds the moderation tabs; Applications counts only
// undecided requests.
type ParticipantCountsView struct {
	Participants, Applications, Invitations int64
	// NotRegistered: invited people whose account was never set up; MailFailed: invitations whose mail failed.
	NotRegistered, MailFailed int64
}

type ParticipantsListResult struct {
	Participants []ParticipantView
	NextCursor   uuid.UUID
	HasMore      bool
	Total        int64
	Counts       ParticipantCountsView
}

type SolutionAttemptView struct {
	ID, EventTeamID, TeamChallengeID, EventChallengeID, EventExerciseID, UserID uuid.UUID
	TeamName, ChallengeName, ParticipantName, Answer                            string
	AutomaticCorrect                                                            bool
	Decision                                                                    challengeAttemptModel.Decision
	DecisionReason                                                              *string
	DecidedBy                                                                   *uuid.UUID
	DecidedAt                                                                   *time.Time
	// DecisionID is the latest verdict (nil while there is none): what the next decision says it saw.
	DecisionID *uuid.UUID
	Correct    bool
	ReceivedAt time.Time
	Points     *int32
	// AttemptsAllowed is the task's effective flag attempt limit (nil = unlimited); AttemptsUsed the team's
	// counted wrong submissions on it.
	AttemptsAllowed *int32
	AttemptsUsed    int64
}

type SolutionAttemptsListResult struct {
	Items      []SolutionAttemptView
	NextCursor uuid.UUID
	// NextSortCursor is the cursor of the next page of a sorted list.
	NextSortCursor string
	HasMore        bool
	Total          int64
}

type SolutionAttemptDecisionView struct {
	AttemptID uuid.UUID
	// DecisionID is the verdict just given.
	DecisionID uuid.UUID
	Decision   challengeAttemptModel.Decision
	Reason     string
	DecidedBy  uuid.UUID
	DecidedAt  time.Time
	Correct    bool
}

func toParticipantView(p participantModel.Participant) ParticipantView {
	return ParticipantView{
		UserID:           p.UserID,
		TeamID:           p.TeamID,
		Status:           p.Status,
		Invited:          p.Invited,
		InvitedToTeam:    p.InvitedToTeam,
		InvitedTeamID:    p.InvitedTeamID,
		Pseudonym:        p.Pseudonym,
		CreatedAt:        p.CreatedAt,
		DecidedAt:        p.DecidedAt,
		InvitationSentAt: p.InvitationSentAt,
		ConfirmedAt:      p.ConfirmedAt,
	}
}
