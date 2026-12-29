package eventFormRepo

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
)

type Queries interface {
	fieldPolicyQueries
	GetLatestEventFormVersion(context.Context, uuid.UUID) (postgres.EventFormVersion, error)
	GetEventFormVersionByID(context.Context, postgres.GetEventFormVersionByIDParams) (postgres.EventFormVersion, error)
	GetLatestEventFormVersionByFormID(context.Context, uuid.UUID) (postgres.EventFormVersion, error)
	CreateInitialEventForm(context.Context, postgres.CreateInitialEventFormParams) (postgres.EventFormVersion, error)
	CreateEventFormVersion(context.Context, postgres.CreateEventFormVersionParams) (postgres.EventFormVersion, error)
	PublishEventFormVersion(context.Context, postgres.PublishEventFormVersionParams) (postgres.PublishEventFormVersionRow, error)
	UpdateEventFormSettings(context.Context, postgres.UpdateEventFormSettingsParams) (int64, error)
	UpdateEventFormTitle(context.Context, postgres.UpdateEventFormTitleParams) (int64, error)
	CreateEventFormDelivery(context.Context, postgres.CreateEventFormDeliveryParams) (int64, error)
	CreateEventFormAssignment(context.Context, postgres.CreateEventFormAssignmentParams) (postgres.EventFormAssignment, error)
	GetEventFormAnswer(context.Context, postgres.GetEventFormAnswerParams) (postgres.EventFormAnswer, error)
	UpsertEventFormAnswer(context.Context, postgres.UpsertEventFormAnswerParams) (postgres.EventFormAnswer, error)
	ListEventFormAnswers(context.Context, postgres.ListEventFormAnswersParams) ([]postgres.ListEventFormAnswersRow, error)
	ListEventFormAssignmentsByTrigger(context.Context, postgres.ListEventFormAssignmentsByTriggerParams) ([]postgres.EventFormAssignment, error)
	ListEventForms(context.Context, uuid.UUID) ([]postgres.ListEventFormsRow, error)
	GetEventForm(context.Context, postgres.GetEventFormParams) (postgres.GetEventFormRow, error)
	GetEventFormDelivery(context.Context, postgres.GetEventFormDeliveryParams) (postgres.EventFormDelivery, error)
	ListEventFormDeliveries(context.Context, postgres.ListEventFormDeliveriesParams) ([]postgres.EventFormDelivery, error)
	ListPendingEventFormDeliveries(context.Context, postgres.ListPendingEventFormDeliveriesParams) ([]postgres.ListPendingEventFormDeliveriesRow, error)
	CompleteEventFormDelivery(context.Context, postgres.CompleteEventFormDeliveryParams) (int64, error)
	SubmitEventFormDelivery(context.Context, postgres.SubmitEventFormDeliveryParams) (int64, error)
	LockEventForm(context.Context, postgres.LockEventFormParams) error
	LockEventFormDeliveries(context.Context, postgres.LockEventFormDeliveriesParams) ([]uuid.UUID, error)
	DeleteEventForm(context.Context, postgres.DeleteEventFormParams) (int64, error)
	ListEventByAnswerAudiences(context.Context, uuid.UUID) ([]postgres.ListEventByAnswerAudiencesRow, error)
	LockEventFormDeliveryGroup(context.Context, postgres.LockEventFormDeliveryGroupParams) error
	LockEventFormAssignmentDeliveries(context.Context, uuid.UUID) error
	DeleteEventFormAssignment(context.Context, postgres.DeleteEventFormAssignmentParams) (int64, error)
	WithdrawEventFormAssignmentDeliveries(context.Context, uuid.UUID) (int64, error)
	IsEventFormAssignmentLive(context.Context, uuid.UUID) (bool, error)
	SettleSupersededEventFormDeliveries(context.Context, postgres.SettleSupersededEventFormDeliveriesParams) (int64, error)
	ClaimNearRequirementReminders(context.Context, postgres.ClaimNearRequirementRemindersParams) ([]postgres.ClaimNearRequirementRemindersRow, error)
	ClaimOverdueRequirementReminders(context.Context, postgres.ClaimOverdueRequirementRemindersParams) ([]postgres.ClaimOverdueRequirementRemindersRow, error)
	ClaimManualRequirementReminders(context.Context, postgres.ClaimManualRequirementRemindersParams) ([]postgres.ClaimManualRequirementRemindersRow, error)
	SetEventFormAssignmentRemind(context.Context, postgres.SetEventFormAssignmentRemindParams) (int64, error)
	ListEventFormWaitingChecks(context.Context, uuid.UUID) ([]postgres.ListEventFormWaitingChecksRow, error)
	GetEventFormUserTeam(context.Context, postgres.GetEventFormUserTeamParams) (uuid.NullUUID, error)
	ListEventFormPassedSubjects(context.Context, postgres.ListEventFormPassedSubjectsParams) ([]uuid.UUID, error)
	AcceptEventFormDelivery(context.Context, postgres.AcceptEventFormDeliveryParams) (int64, error)
	ReturnEventFormDelivery(context.Context, postgres.ReturnEventFormDeliveryParams) (int64, error)
	WaiveEventFormDelivery(context.Context, postgres.WaiveEventFormDeliveryParams) (int64, error)
	GetEventFormAssignmentReview(context.Context, uuid.UUID) (string, error)
	GetEventFormAssignmentSubject(context.Context, uuid.UUID) (string, error)
	PropagateEventFormDeliveryToTeam(context.Context, postgres.PropagateEventFormDeliveryToTeamParams) (int64, error)
	SyncEventFormDeliveryFromTeam(context.Context, postgres.SyncEventFormDeliveryFromTeamParams) (int64, error)
	ListEventRegistrationSensitiveKeys(context.Context, uuid.UUID) ([]string, error)
	ListEventTeamSensitiveKeys(context.Context, uuid.UUID) ([]string, error)
	ListEventFormSensitiveKeys(context.Context, uuid.UUID) ([]string, error)
	ListEventFormAssignmentsOfForm(context.Context, postgres.ListEventFormAssignmentsOfFormParams) ([]postgres.EventFormAssignment, error)
	GetEventFormAssignmentOfForm(context.Context, postgres.GetEventFormAssignmentOfFormParams) (postgres.EventFormAssignment, error)
	CountEventFormAssignmentImpact(context.Context, uuid.UUID) (postgres.CountEventFormAssignmentImpactRow, error)
	SetEventFormAssignmentBlocks(context.Context, postgres.SetEventFormAssignmentBlocksParams) (int64, error)
	ListActiveFutureTimedEventFormAssignments(context.Context, uuid.UUID) ([]postgres.EventFormAssignment, error)
	ListDueTimedEventFormAssignmentsForUpdate(context.Context, postgres.ListDueTimedEventFormAssignmentsForUpdateParams) ([]postgres.EventFormAssignment, error)
	MarkEventFormAssignmentMaterialized(context.Context, postgres.MarkEventFormAssignmentMaterializedParams) (int64, error)
	HasIncompleteRequiredEventFormDelivery(context.Context, postgres.HasIncompleteRequiredEventFormDeliveryParams) (bool, error)
	ListIncompleteRequiredEventFormGates(context.Context, postgres.ListIncompleteRequiredEventFormGatesParams) ([]postgres.ListIncompleteRequiredEventFormGatesRow, error)
	ListEventFormRecipientCandidates(context.Context, uuid.UUID) ([]postgres.ListEventFormRecipientCandidatesRow, error)
	ListEventRegistrationErasedKeys(ctx context.Context, arg postgres.ListEventRegistrationErasedKeysParams) ([]postgres.ListEventRegistrationErasedKeysRow, error)
	ListLatestRegistrationAnswersForUsers(ctx context.Context, arg postgres.ListLatestRegistrationAnswersForUsersParams) ([]postgres.ListLatestRegistrationAnswersForUsersRow, error)
}

type RecipientCandidate struct {
	UserID          uuid.UUID
	TeamID          *uuid.UUID
	TeamRole        *int16
	TeamMemberCount int32
}

type Version struct {
	ID, FormID, EventID uuid.UUID
	Form                eventFormModel.Form
	CreatedAt           time.Time
}
type Form struct {
	ID, EventID          uuid.UUID
	Title                string
	Enabled, Required    bool
	Current              Version
	CreatedAt, UpdatedAt time.Time
	// HasAnswers: somebody has answered the form, so it can only be switched off; read with the form, never written.
	HasAnswers bool
}

type PendingDelivery struct {
	Form          Form
	FormVersionID uuid.UUID
	UserID        uuid.UUID
	AssignmentID  uuid.UUID
	Presentation  eventFormModel.Presentation
	Dismissible   bool
	Gates         []eventFormModel.Capability
	CreatedAt     time.Time
	State         eventFormModel.State
	ReturnReason  string
	// Deadline, AfterDeadline and BlocksEnabled are the assignment's: BlocksNow reads them at the moment.
	Deadline      *time.Time
	AfterDeadline eventFormModel.AfterDeadline
	BlocksEnabled bool
}
type Answer struct {
	EventID, UserID, FormVersionID uuid.UUID
	FormID                         uuid.UUID
	Version                        int32
	Document                       eventContentModel.Document
	Name, Email                    string
	Values                         map[string]any
	SubmittedAt                    time.Time
	// TeamID is the team an answer to a requirement of a team was written for; the nil uuid for the answer of a person.
	TeamID uuid.UUID
	// ErasedKeys are the questions whose answers the retention job removed from this row.
	ErasedKeys []string
}

// Assignment is the persisted rule needed by the signal hook. It deliberately
// keeps the storage identity separate from the validated domain configuration.
type Assignment struct {
	ID, EventID, FormID uuid.UUID
	Rule                eventFormModel.Assignment
	// BlocksEnabled: the gates of the requirement hold (the organizer switched them on, or it was made before the event ran).
	BlocksEnabled bool
	CreatedAt     time.Time
}

type Delivery struct {
	FormVersionID, UserID, AssignmentID uuid.UUID
	Presentation                        eventFormModel.Presentation
	Dismissible                         bool
	Gates                               []eventFormModel.Capability
	CompletedAt                         *time.Time
	CreatedAt                           time.Time
	State                               eventFormModel.State
	// AnsweredBy is who answered; for a requirement of a team, the member whose answer is the team's.
	AnsweredBy *uuid.UUID
	// ForTeam: the delivery is of a team as a whole (CreateDelivery then takes the state of a member who answered).
	ForTeam                           bool
	SubmittedAt, ReviewedAt, WaivedAt *time.Time
	ReviewedBy, WaivedBy              *uuid.UUID
	ReturnReason, WaiveReason         string
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

func (r *Repository) Latest(ctx context.Context, eventID uuid.UUID) (Version, error) {
	row, err := r.q.GetLatestEventFormVersion(ctx, eventID)
	if err != nil {
		return Version{}, err
	}
	return versionToDomain(row)
}

// LatestByFormID resolves the immutable version that a newly materialized
// delivery must require. A delivery keeps that version even if moderators
// later publish a newer one.
func (r *Repository) LatestByFormID(ctx context.Context, formID uuid.UUID) (Version, error) {
	row, err := r.q.GetLatestEventFormVersionByFormID(ctx, formID)
	if err != nil {
		return Version{}, err
	}
	return versionToDomain(row)
}

func (r *Repository) GetVersion(ctx context.Context, eventID, versionID uuid.UUID) (Version, error) {
	row, err := r.q.GetEventFormVersionByID(ctx, postgres.GetEventFormVersionByIDParams{EventID: eventID, ID: versionID})
	if err != nil {
		return Version{}, err
	}
	return versionToDomain(row)
}

func (r *Repository) ListForms(ctx context.Context, eventID uuid.UUID) ([]Form, error) {
	rows, err := r.q.ListEventForms(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]Form, 0, len(rows))
	for _, row := range rows {
		value, err := formFromRow(row.ID, row.EventID, row.Title, row.Enabled, row.Required, row.CreatedAt, row.UpdatedAt, row.CurrentVersionID, row.CurrentVersion, row.CurrentDocument, row.VersionCreatedAt)
		if err != nil {
			return nil, err
		}
		value.HasAnswers = row.HasAnswers
		out = append(out, value)
	}
	return out, nil
}

func (r *Repository) GetForm(ctx context.Context, eventID, formID uuid.UUID) (Form, error) {
	row, err := r.q.GetEventForm(ctx, postgres.GetEventFormParams{EventID: eventID, FormID: formID})
	if err != nil {
		return Form{}, err
	}
	value, err := formFromRow(row.ID, row.EventID, row.Title, row.Enabled, row.Required, row.CreatedAt, row.UpdatedAt, row.CurrentVersionID, row.CurrentVersion, row.CurrentDocument, row.VersionCreatedAt)
	value.HasAnswers = row.HasAnswers
	return value, err
}

// DeleteForm removes a form nobody has answered; false: it has answers. The caller holds the form (LockForm).
func (r *Repository) DeleteForm(ctx context.Context, eventID, formID uuid.UUID) (bool, error) {
	if _, err := r.q.LockEventFormDeliveries(ctx, postgres.LockEventFormDeliveriesParams{EventID: eventID, FormID: formID}); err != nil {
		return false, err
	}
	rows, err := r.q.DeleteEventForm(ctx, postgres.DeleteEventFormParams{FormID: formID, EventID: eventID})
	return rows == 1, err
}

func (r *Repository) UpdateFormTitle(ctx context.Context, eventID, formID uuid.UUID, title string, at time.Time) error {
	_, err := r.q.UpdateEventFormTitle(ctx, postgres.UpdateEventFormTitleParams{EventID: eventID, FormID: formID, Title: title, UpdatedAt: at})
	return err
}

// PublishVersion atomically creates an immutable version and moves the stable
// form's manager-facing current settings to that exact version.
func (r *Repository) PublishVersion(ctx context.Context, value Version, title string) (Version, error) {
	document, err := json.Marshal(value.Form.Document)
	if err != nil {
		return Version{}, err
	}
	row, err := r.q.PublishEventFormVersion(ctx, postgres.PublishEventFormVersionParams{
		ID: value.ID, FormID: value.FormID, EventID: value.EventID, Version: value.Form.Version,
		Enabled: value.Form.Enabled, Required: value.Form.Required, Document: document,
		CreatedAt: value.CreatedAt, UpdatedAt: value.CreatedAt, Title: title,
	})
	if err != nil {
		return Version{}, err
	}
	return versionToDomain(postgres.EventFormVersion{ID: row.ID, EventID: row.EventID, FormID: row.FormID, Version: row.Version, Enabled: row.Enabled, Required: row.Required, Document: row.Document, CreatedAt: row.CreatedAt})
}

func (r *Repository) CreateForm(ctx context.Context, id, versionID, eventID uuid.UUID, title string, value eventFormModel.Form, at time.Time) (Form, error) {
	document, err := json.Marshal(value.Document)
	if err != nil {
		return Form{}, err
	}
	row, err := r.q.CreateInitialEventForm(ctx, postgres.CreateInitialEventFormParams{ID: versionID, FormID: id, EventID: eventID, Title: title, Purpose: "other", Version: value.Version, Enabled: value.Enabled, Required: value.Required, Document: document, CreatedAt: at})
	if err != nil {
		return Form{}, err
	}
	version, err := versionToDomain(row)
	if err != nil {
		return Form{}, err
	}
	return Form{ID: id, EventID: eventID, Title: title, Enabled: value.Enabled, Required: value.Required, Current: version, CreatedAt: at, UpdatedAt: at}, nil
}

func formFromRow(id, eventID uuid.UUID, title string, enabled, required bool, createdAt, updatedAt time.Time, versionID uuid.UUID, version int32, document []byte, versionCreatedAt time.Time) (Form, error) {
	var doc eventContentModel.Document
	if err := json.Unmarshal(document, &doc); err != nil {
		return Form{}, err
	}
	return Form{ID: id, EventID: eventID, Title: title, Enabled: enabled, Required: required, Current: Version{ID: versionID, FormID: id, EventID: eventID, Form: eventFormModel.Form{Version: version, Enabled: enabled, Required: required, Document: doc}, CreatedAt: versionCreatedAt}, CreatedAt: createdAt, UpdatedAt: updatedAt}, nil
}
func (r *Repository) Create(ctx context.Context, value Version) (Version, error) {
	document, err := json.Marshal(value.Form.Document)
	if err != nil {
		return Version{}, err
	}
	formID := value.FormID
	if formID == uuid.Nil {
		formID = value.ID
	}
	params := postgres.CreateEventFormVersionParams{ID: value.ID, FormID: formID, EventID: value.EventID, Version: value.Form.Version, Enabled: value.Form.Enabled, Required: value.Form.Required, Document: document, CreatedAt: value.CreatedAt, RequireExisting: value.Form.RequireExisting, BlockSubmissions: value.Form.BlockSubmissions}
	var row postgres.EventFormVersion
	if value.FormID == uuid.Nil {
		row, err = r.q.CreateInitialEventForm(ctx, postgres.CreateInitialEventFormParams{
			ID: value.ID, FormID: formID, EventID: value.EventID, Version: value.Form.Version,
			Enabled: value.Form.Enabled, Required: value.Form.Required, Document: document,
			RequireExisting: value.Form.RequireExisting, BlockSubmissions: value.Form.BlockSubmissions,
			CreatedAt: value.CreatedAt, Title: "Registration form", Purpose: "registration",
		})
	} else {
		row, err = r.q.CreateEventFormVersion(ctx, params)
	}
	if err != nil {
		return Version{}, err
	}
	if value.FormID != uuid.Nil {
		if _, err = r.q.UpdateEventFormSettings(ctx, postgres.UpdateEventFormSettingsParams{FormID: formID, Enabled: value.Form.Enabled, Required: value.Form.Required, UpdatedAt: value.CreatedAt}); err != nil {
			return Version{}, err
		}
	}
	return versionToDomain(row)
}
func (r *Repository) Answer(ctx context.Context, eventID, userID, formVersionID uuid.UUID) (Answer, error) {
	row, err := r.q.GetEventFormAnswer(ctx, postgres.GetEventFormAnswerParams{EventID: eventID, UserID: userID, FormVersionID: formVersionID})
	if err != nil {
		return Answer{}, err
	}
	return answerToDomain(row)
}
func (r *Repository) SaveAnswer(ctx context.Context, value Answer) (Answer, error) {
	answers, err := json.Marshal(value.Values)
	if err != nil {
		return Answer{}, err
	}
	row, err := r.q.UpsertEventFormAnswer(ctx, postgres.UpsertEventFormAnswerParams{EventID: value.EventID, UserID: value.UserID, FormVersionID: value.FormVersionID, Answers: answers, SubmittedAt: value.SubmittedAt, TeamID: value.TeamID})
	if err != nil {
		return Answer{}, err
	}
	return answerToDomain(row)
}

func (r *Repository) ListAnswers(ctx context.Context, eventID, formID uuid.UUID) ([]Answer, error) {
	rows, err := r.q.ListEventFormAnswers(ctx, postgres.ListEventFormAnswersParams{EventID: eventID, FormID: formID})
	if err != nil {
		return nil, err
	}
	answers := make([]Answer, 0, len(rows))
	for _, row := range rows {
		var values map[string]any
		if err = json.Unmarshal(row.Answers, &values); err != nil {
			return nil, err
		}
		var document eventContentModel.Document
		if err = json.Unmarshal(row.Document, &document); err != nil {
			return nil, err
		}
		answers = append(answers, Answer{EventID: row.EventID, UserID: row.UserID, FormVersionID: row.FormVersionID, FormID: row.FormID, Version: row.Version, Document: document, Name: row.Name, Email: row.Email, Values: values, SubmittedAt: row.SubmittedAt, TeamID: row.TeamID, ErasedKeys: row.ErasedKeys})
	}
	return answers, nil
}

func (r *Repository) ListAssignmentsByTrigger(ctx context.Context, eventID uuid.UUID, trigger eventFormModel.Trigger) ([]Assignment, error) {
	rows, err := r.q.ListEventFormAssignmentsByTrigger(ctx, postgres.ListEventFormAssignmentsByTriggerParams{EventID: eventID, Trigger: string(trigger)})
	if err != nil {
		return nil, err
	}
	out := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		assignment, err := assignmentToDomain(row)
		if err != nil {
			return nil, err
		}
		out = append(out, assignment)
	}
	return out, nil
}

// ListActiveFutureTimedAssignments also includes a manual assignment after its
// initial audience snapshot. Both use the enrollment signal only when their
// explicit include-future flag is set.
func (r *Repository) ListActiveFutureTimedAssignments(ctx context.Context, eventID uuid.UUID) ([]Assignment, error) {
	rows, err := r.q.ListActiveFutureTimedEventFormAssignments(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		assignment, err := assignmentToDomain(row)
		if err != nil {
			return nil, err
		}
		out = append(out, assignment)
	}
	return out, nil
}

// ListDueTimedAssignmentsForUpdate must be used inside the caller's unit of
// work. The row locks make the subsequent delivery writes and materialization
// marker one all-or-nothing operation across backend replicas.
func (r *Repository) ListDueTimedAssignmentsForUpdate(ctx context.Context, now time.Time, limit int32) ([]Assignment, error) {
	rows, err := r.q.ListDueTimedEventFormAssignmentsForUpdate(ctx, postgres.ListDueTimedEventFormAssignmentsForUpdateParams{NowAt: pgtype.Timestamptz{Time: now, Valid: true}, LimitVal: limit})
	if err != nil {
		return nil, err
	}
	out := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		assignment, err := assignmentToDomain(row)
		if err != nil {
			return nil, err
		}
		out = append(out, assignment)
	}
	return out, nil
}

func (r *Repository) MarkAssignmentMaterialized(ctx context.Context, assignmentID uuid.UUID, at time.Time) error {
	_, err := r.q.MarkEventFormAssignmentMaterialized(ctx, postgres.MarkEventFormAssignmentMaterializedParams{ID: assignmentID, MaterializedAt: pgtype.Timestamptz{Time: at, Valid: true}})
	return err
}

func (r *Repository) HasIncompleteRequiredDelivery(ctx context.Context, eventID, userID uuid.UUID, capability eventFormModel.Capability) (bool, error) {
	return r.q.HasIncompleteRequiredEventFormDelivery(ctx, postgres.HasIncompleteRequiredEventFormDeliveryParams{EventID: eventID, UserID: userID, Capability: []byte(capability)})
}

// FormGate is a required form the person has not completed and what it blocks until they do.
type FormGate struct {
	FormID uuid.UUID
	Title  string
	Blocks []eventFormModel.Capability
}

// IncompleteGates lists the required forms the person has not completed that block something.
func (r *Repository) IncompleteGates(ctx context.Context, eventID, userID uuid.UUID) ([]FormGate, error) {
	rows, err := r.q.ListIncompleteRequiredEventFormGates(ctx, postgres.ListIncompleteRequiredEventFormGatesParams{EventID: eventID, UserID: userID})
	if err != nil {
		return nil, err
	}
	out := make([]FormGate, 0, len(rows))
	for _, row := range rows {
		var blocks []eventFormModel.Capability
		if err = json.Unmarshal(row.Gates, &blocks); err != nil {
			return nil, fmt.Errorf("decode form gates: %w", err)
		}
		out = append(out, FormGate{FormID: row.FormID, Title: row.Title, Blocks: blocks})
	}
	return out, nil
}

func assignmentToDomain(row postgres.EventFormAssignment) (Assignment, error) {
	var audience eventFormModel.Audience
	var gates []eventFormModel.Capability
	if err := json.Unmarshal(row.Audience, &audience); err != nil {
		return Assignment{}, fmt.Errorf("decode form audience: %w", err)
	}
	if err := json.Unmarshal(row.Gates, &gates); err != nil {
		return Assignment{}, fmt.Errorf("decode form gates: %w", err)
	}
	rule := eventFormModel.Assignment{Trigger: eventFormModel.Trigger(row.Trigger), Audience: audience, Presentation: eventFormModel.Presentation(row.Presentation), Dismissible: row.Dismissible, Gates: gates, Review: eventFormModel.Review(row.Review), Subject: eventFormModel.Subject(row.Subject), AfterDeadline: eventFormModel.AfterDeadline(row.AfterDeadline), Deadline: timestamptzPtr(row.DeadlineAt), Remind: row.Remind}
	if row.At.Valid {
		at := row.At.Time
		rule.At = &at
	}
	if err := rule.Validate(); err != nil {
		return Assignment{}, err
	}
	return Assignment{ID: row.ID, EventID: row.EventID, FormID: row.FormID, Rule: rule, BlocksEnabled: row.BlocksEnabled, CreatedAt: row.CreatedAt}, nil
}

// CreateDelivery is safe for replay: a pre-existing form-version/user pair
// returns false without rewriting its pending/completed state.
func (r *Repository) CreateDelivery(ctx context.Context, value Delivery) (bool, error) {
	gates, err := json.Marshal(value.Gates)
	if err != nil {
		return false, err
	}
	affected, err := r.q.CreateEventFormDelivery(ctx, postgres.CreateEventFormDeliveryParams{
		FormVersionID: value.FormVersionID, UserID: value.UserID, AssignmentID: value.AssignmentID,
		Presentation: string(value.Presentation), Dismissible: value.Dismissible, Gates: gates, CreatedAt: value.CreatedAt,
	})
	if err == nil && affected == 1 && value.ForTeam {
		_, err = r.q.SyncEventFormDeliveryFromTeam(ctx, postgres.SyncEventFormDeliveryFromTeamParams{FormVersionID: value.FormVersionID, UserID: value.UserID})
	}
	return affected == 1, err
}

func (r *Repository) CreateAssignment(ctx context.Context, value Assignment, includeFuture bool, enabled bool, at time.Time) (Assignment, error) {
	if err := value.Rule.Validate(); err != nil {
		return Assignment{}, err
	}
	audience, err := json.Marshal(value.Rule.Audience)
	if err != nil {
		return Assignment{}, err
	}
	gates, err := json.Marshal(value.Rule.Gates)
	if err != nil {
		return Assignment{}, err
	}
	var scheduledAt pgtype.Timestamptz
	if value.Rule.At != nil {
		scheduledAt = pgtype.Timestamptz{Time: *value.Rule.At, Valid: true}
	}
	row, err := r.q.CreateEventFormAssignment(ctx, postgres.CreateEventFormAssignmentParams{ID: value.ID, EventID: value.EventID, FormID: value.FormID, Trigger: string(value.Rule.Trigger), Audience: audience, IncludeFutureParticipants: includeFuture, Presentation: string(value.Rule.Presentation), Dismissible: value.Rule.Dismissible, Gates: gates, At: scheduledAt, Enabled: enabled, CreatedAt: at, UpdatedAt: at, Review: string(reviewOrAuto(value.Rule.Review)), DeadlineAt: timestamptzOf(value.Rule.Deadline), AfterDeadline: string(afterOrMark(value.Rule.AfterDeadline)), BlocksEnabled: value.BlocksEnabled, Subject: string(subjectOrPerson(value.Rule.Subject)), Remind: value.Rule.Remind})
	if err != nil {
		return Assignment{}, err
	}
	return assignmentToDomain(row)
}

func (r *Repository) GetDelivery(ctx context.Context, eventID, formID, userID uuid.UUID) (Delivery, error) {
	row, err := r.q.GetEventFormDelivery(ctx, postgres.GetEventFormDeliveryParams{EventID: eventID, FormID: formID, UserID: userID})
	if err != nil {
		return Delivery{}, err
	}
	return deliveryToDomain(row)
}

// DeliveryCursor is the place after which the next page of deliveries starts: the last row of the page before.
type DeliveryCursor struct {
	CreatedAt     time.Time
	UserID        uuid.UUID
	FormVersionID uuid.UUID
}

// ListDeliveries lists a page of the deliveries of a form, oldest first: after the cursor (nil: from the start), at most limit rows.
func (r *Repository) ListDeliveries(ctx context.Context, eventID, formID uuid.UUID, after *DeliveryCursor, limit int) ([]Delivery, error) {
	arg := postgres.ListEventFormDeliveriesParams{EventID: eventID, FormID: formID, LimitVal: int32(limit)}
	if after != nil {
		arg.AfterCreatedAt = pgtype.Timestamptz{Time: after.CreatedAt, Valid: true}
		arg.AfterUserID = uuid.NullUUID{UUID: after.UserID, Valid: true}
		arg.AfterVersionID = uuid.NullUUID{UUID: after.FormVersionID, Valid: true}
	}
	rows, err := r.q.ListEventFormDeliveries(ctx, arg)
	if err != nil {
		return nil, err
	}
	out := make([]Delivery, 0, len(rows))
	for _, row := range rows {
		value, err := deliveryToDomain(row)
		if err != nil {
			return nil, err
		}
		out = append(out, value)
	}
	return out, nil
}

func (r *Repository) ListPendingDeliveries(ctx context.Context, eventID, userID uuid.UUID) ([]PendingDelivery, error) {
	rows, err := r.q.ListPendingEventFormDeliveries(ctx, postgres.ListPendingEventFormDeliveriesParams{EventID: eventID, UserID: userID})
	if err != nil {
		return nil, err
	}
	out := make([]PendingDelivery, 0, len(rows))
	for _, row := range rows {
		var gates []eventFormModel.Capability
		if err := json.Unmarshal(row.Gates, &gates); err != nil {
			return nil, err
		}
		form, err := formFromRow(row.FormID, eventID, row.Title, row.FormEnabled, row.FormRequired, row.CreatedAt, row.CreatedAt, row.FormVersionID, row.Version, row.Document, row.CreatedAt)
		if err != nil {
			return nil, err
		}
		out = append(out, PendingDelivery{Form: form, FormVersionID: row.FormVersionID, UserID: row.UserID, AssignmentID: row.AssignmentID, Presentation: eventFormModel.Presentation(row.Presentation), Dismissible: row.Dismissible, Gates: gates, CreatedAt: row.CreatedAt, State: eventFormModel.State(row.State), ReturnReason: row.ReturnReason.String,
			Deadline: timestamptzPtr(row.DeadlineAt), AfterDeadline: eventFormModel.AfterDeadline(row.AfterDeadline), BlocksEnabled: row.BlocksEnabled})
	}
	return out, nil
}

// LockForm locks the row of the form until the end of the transaction.
func (r *Repository) LockForm(ctx context.Context, eventID, formID uuid.UUID) error {
	return r.q.LockEventForm(ctx, postgres.LockEventFormParams{FormID: formID, EventID: eventID})
}

// ByAnswerAudience is a rule that picks people by an answer to a question of the registration form.
type ByAnswerAudience struct{ FormTitle, Key string }

func (r *Repository) ByAnswerAudiences(ctx context.Context, eventID uuid.UUID) ([]ByAnswerAudience, error) {
	rows, err := r.q.ListEventByAnswerAudiences(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]ByAnswerAudience, 0, len(rows))
	for _, row := range rows {
		out = append(out, ByAnswerAudience{FormTitle: row.FormTitle, Key: row.AnswerKey})
	}
	return out, nil
}

// LockAssignmentDeliveries locks every delivery of a rule (in the order of user_id) until the end of the transaction.
func (r *Repository) LockAssignmentDeliveries(ctx context.Context, assignmentID uuid.UUID) error {
	return r.q.LockEventFormAssignmentDeliveries(ctx, assignmentID)
}

// DeleteAssignment marks the rule deleted and switched off; false when it was not there or was deleted already.
func (r *Repository) DeleteAssignment(ctx context.Context, eventID, formID, assignmentID uuid.UUID, at time.Time) (bool, error) {
	n, err := r.q.DeleteEventFormAssignment(ctx, postgres.DeleteEventFormAssignmentParams{ID: assignmentID, EventID: eventID, FormID: formID, At: pgtype.Timestamptz{Time: at, Valid: true}})
	return n == 1, err
}

// WithdrawAssignmentDeliveries removes the deliveries of a rule that nobody has answered and says how many went.
func (r *Repository) WithdrawAssignmentDeliveries(ctx context.Context, assignmentID uuid.UUID) (int64, error) {
	return r.q.WithdrawEventFormAssignmentDeliveries(ctx, assignmentID)
}

// ReminderTarget is one person to remind of one requirement and what to say.
type ReminderTarget struct {
	UserID, EventID uuid.UUID
	FormTitle       string
	Deadline        *time.Time
}

// ClaimNearReminders marks and returns the deliveries whose deadline is within the window (once each).
func (r *Repository) ClaimNearReminders(ctx context.Context, now time.Time, window time.Duration, limit int) ([]ReminderTarget, error) {
	rows, err := r.q.ClaimNearRequirementReminders(ctx, postgres.ClaimNearRequirementRemindersParams{NowAt: pgtype.Timestamptz{Time: now, Valid: true}, WindowSeconds: int32(window / time.Second), LimitVal: int32(limit)})
	if err != nil {
		return nil, err
	}
	out := make([]ReminderTarget, 0, len(rows))
	for _, row := range rows {
		out = append(out, ReminderTarget{UserID: row.UserID, EventID: row.EventID, FormTitle: row.FormTitle, Deadline: timestamptzPtr(row.DeadlineAt)})
	}
	return out, nil
}

// ClaimOverdueReminders marks and returns the deliveries whose deadline has passed (once each).
func (r *Repository) ClaimOverdueReminders(ctx context.Context, now time.Time, limit int) ([]ReminderTarget, error) {
	rows, err := r.q.ClaimOverdueRequirementReminders(ctx, postgres.ClaimOverdueRequirementRemindersParams{NowAt: pgtype.Timestamptz{Time: now, Valid: true}, LimitVal: int32(limit)})
	if err != nil {
		return nil, err
	}
	out := make([]ReminderTarget, 0, len(rows))
	for _, row := range rows {
		out = append(out, ReminderTarget{UserID: row.UserID, EventID: row.EventID, FormTitle: row.FormTitle, Deadline: timestamptzPtr(row.DeadlineAt)})
	}
	return out, nil
}

// ClaimManualReminders marks and returns the people of a rule who have not answered and were not reminded within the interval.
func (r *Repository) ClaimManualReminders(ctx context.Context, assignmentID uuid.UUID, now time.Time, interval time.Duration) ([]ReminderTarget, error) {
	rows, err := r.q.ClaimManualRequirementReminders(ctx, postgres.ClaimManualRequirementRemindersParams{AssignmentID: assignmentID, NowAt: pgtype.Timestamptz{Time: now, Valid: true}, IntervalSeconds: int32(interval / time.Second)})
	if err != nil {
		return nil, err
	}
	out := make([]ReminderTarget, 0, len(rows))
	for _, row := range rows {
		out = append(out, ReminderTarget{UserID: row.UserID, EventID: row.EventID, FormTitle: row.FormTitle, Deadline: timestamptzPtr(row.DeadlineAt)})
	}
	return out, nil
}

// WaitingChecks says, per form, how many answers wait for an organiser and since when the oldest does.
type WaitingChecks struct {
	Count int
	Since time.Time
}

func (r *Repository) WaitingChecks(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID]WaitingChecks, error) {
	rows, err := r.q.ListEventFormWaitingChecks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]WaitingChecks, len(rows))
	for _, row := range rows {
		out[row.FormID] = WaitingChecks{Count: int(row.Waiting), Since: row.OldestSince}
	}
	return out, nil
}

// PassedSubjects lists the people who have passed the moment of a signal trigger: registered (approved), applied (waiting or
// approved) or approved. Nil for a trigger that is not a signal.
func (r *Repository) PassedSubjects(ctx context.Context, eventID uuid.UUID, trigger eventFormModel.Trigger) ([]uuid.UUID, error) {
	var statuses []int32
	switch trigger {
	case eventFormModel.TriggerRegistrationOpenCompleted, eventFormModel.TriggerAfterApproval:
		statuses = []int32{2}
	case eventFormModel.TriggerRegistrationApprovalSubmitted:
		statuses = []int32{1, 2}
	default:
		return nil, nil
	}
	return r.q.ListEventFormPassedSubjects(ctx, postgres.ListEventFormPassedSubjectsParams{EventID: eventID, Statuses: statuses})
}

// UserTeam is the team a person is in now (nil: none): the team an answer to a requirement of a team is written for.
func (r *Repository) UserTeam(ctx context.Context, eventID, userID uuid.UUID) (uuid.UUID, error) {
	team, err := r.q.GetEventFormUserTeam(ctx, postgres.GetEventFormUserTeamParams{EventID: eventID, UserID: userID})
	if err != nil {
		return uuid.Nil, err
	}
	return team.UUID, nil
}

// SetRemind switches the automatic reminders of a rule.
func (r *Repository) SetRemind(ctx context.Context, eventID, formID, assignmentID uuid.UUID, remind bool, at time.Time) (bool, error) {
	n, err := r.q.SetEventFormAssignmentRemind(ctx, postgres.SetEventFormAssignmentRemindParams{ID: assignmentID, EventID: eventID, FormID: formID, Remind: remind, UpdatedAt: at})
	return n == 1, err
}

// SettleSuperseded finishes the unfinished deliveries of older versions of the form for everybody who has finished the kept version.
func (r *Repository) SettleSuperseded(ctx context.Context, keptVersionID uuid.UUID, at time.Time) error {
	_, err := r.q.SettleSupersededEventFormDeliveries(ctx, postgres.SettleSupersededEventFormDeliveriesParams{KeptVersionID: keptVersionID, At: pgtype.Timestamptz{Time: at, Valid: true}})
	return err
}

// AssignmentLive says the rule is not deleted.
func (r *Repository) AssignmentLive(ctx context.Context, assignmentID uuid.UUID) (bool, error) {
	return r.q.IsEventFormAssignmentLive(ctx, assignmentID)
}

// LockDeliveryGroup locks the delivery of a person and, for a requirement of a team, of every member of the team (in the
// order of user_id) until the end of the transaction: the answer and the decision on it never overlap.
func (r *Repository) LockDeliveryGroup(ctx context.Context, eventID, assignmentID, userID uuid.UUID, forTeam bool) error {
	return r.q.LockEventFormDeliveryGroup(ctx, postgres.LockEventFormDeliveryGroupParams{AssignmentID: assignmentID, UserID: userID, ForTeam: forTeam, EventID: eventID})
}

func (r *Repository) CompleteDelivery(ctx context.Context, formVersionID, userID uuid.UUID, completedAt time.Time) (bool, error) {
	affected, err := r.q.CompleteEventFormDelivery(ctx, postgres.CompleteEventFormDeliveryParams{FormVersionID: formVersionID, UserID: userID, CompletedAt: pgtype.Timestamptz{Time: completedAt, Valid: true}})
	return affected == 1, err
}

func (r *Repository) ListRecipientCandidates(ctx context.Context, eventID uuid.UUID) ([]RecipientCandidate, error) {
	rows, err := r.q.ListEventFormRecipientCandidates(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]RecipientCandidate, 0, len(rows))
	for _, row := range rows {
		candidate := RecipientCandidate{UserID: row.UserID, TeamMemberCount: row.TeamMemberCount}
		if row.TeamID.Valid {
			teamID := row.TeamID.UUID
			candidate.TeamID = &teamID
		}
		if row.TeamRole.Valid {
			role := row.TeamRole.Int16
			candidate.TeamRole = &role
		}
		out = append(out, candidate)
	}
	return out, nil
}

func versionToDomain(row postgres.EventFormVersion) (Version, error) {
	var doc eventContentModel.Document
	if err := json.Unmarshal(row.Document, &doc); err != nil {
		return Version{}, err
	}
	return Version{ID: row.ID, FormID: row.FormID, EventID: row.EventID, Form: eventFormModel.Form{Version: row.Version, Enabled: row.Enabled, Required: row.Required, Document: doc, RequireExisting: row.RequireExisting, BlockSubmissions: row.BlockSubmissions}, CreatedAt: row.CreatedAt}, nil
}
func answerToDomain(row postgres.EventFormAnswer) (Answer, error) {
	var values map[string]any
	if err := json.Unmarshal(row.Answers, &values); err != nil {
		return Answer{}, err
	}
	return Answer{EventID: row.EventID, UserID: row.UserID, FormVersionID: row.FormVersionID, Values: values, SubmittedAt: row.SubmittedAt}, nil
}

func deliveryToDomain(row postgres.EventFormDelivery) (Delivery, error) {
	var gates []eventFormModel.Capability
	if err := json.Unmarshal(row.Gates, &gates); err != nil {
		return Delivery{}, err
	}
	value := Delivery{FormVersionID: row.FormVersionID, UserID: row.UserID, AssignmentID: row.AssignmentID, Presentation: eventFormModel.Presentation(row.Presentation), Dismissible: row.Dismissible, Gates: gates, CreatedAt: row.CreatedAt, State: eventFormModel.State(row.State), ReturnReason: row.ReturnReason.String, WaiveReason: row.WaiveReason.String}
	value.SubmittedAt, value.ReviewedAt, value.WaivedAt = timestamptzPtr(row.SubmittedAt), timestamptzPtr(row.ReviewedAt), timestamptzPtr(row.WaivedAt)
	value.ReviewedBy, value.WaivedBy = uuidPtr(row.ReviewedBy), uuidPtr(row.WaivedBy)
	value.AnsweredBy = uuidPtr(row.AnsweredBy)
	if row.CompletedAt.Valid {
		completedAt := row.CompletedAt.Time
		value.CompletedAt = &completedAt
	}
	return value, nil
}

// ErasedRegistrationKeys returns, for the listed users who have any, the questions of the registration form whose answers
// were erased and not given again.
func (r *Repository) ErasedRegistrationKeys(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID) (map[uuid.UUID][]string, error) {
	out := map[uuid.UUID][]string{}
	if len(userIDs) == 0 {
		return out, nil
	}
	rows, err := r.q.ListEventRegistrationErasedKeys(ctx, postgres.ListEventRegistrationErasedKeysParams{EventID: eventID, UserIds: userIDs})
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.UserID] = row.ErasedKeys
	}
	return out, nil
}

// LatestRegistrationAnswers returns each listed user's newest registration
// form answers in one query (moderation list columns). Users without an
// answer are absent from the map.
func (r *Repository) LatestRegistrationAnswers(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID) (map[uuid.UUID]map[string]any, error) {
	out := make(map[uuid.UUID]map[string]any, len(userIDs))
	if len(userIDs) == 0 {
		return out, nil
	}
	rows, err := r.q.ListLatestRegistrationAnswersForUsers(ctx, postgres.ListLatestRegistrationAnswersForUsersParams{EventID: eventID, UserIds: userIDs})
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		var values map[string]any
		if err = json.Unmarshal(row.Answers, &values); err != nil {
			return nil, err
		}
		out[row.UserID] = values
	}
	return out, nil
}

func reviewOrAuto(r eventFormModel.Review) eventFormModel.Review {
	if r == "" {
		return eventFormModel.ReviewAuto
	}
	return r
}

func timestamptzPtr(v pgtype.Timestamptz) *time.Time {
	if !v.Valid {
		return nil
	}
	t := v.Time
	return &t
}

func uuidPtr(v uuid.NullUUID) *uuid.UUID {
	if !v.Valid {
		return nil
	}
	id := v.UUID
	return &id
}

// ReviewOf is how the answers of an assignment are accepted.
func (r *Repository) ReviewOf(ctx context.Context, assignmentID uuid.UUID) (eventFormModel.Review, error) {
	value, err := r.q.GetEventFormAssignmentReview(ctx, assignmentID)
	if err != nil {
		return "", err
	}
	return eventFormModel.Review(value), nil
}

// Submit marks an answer that waits for the organizer; false when the delivery is not pending or returned.
func (r *Repository) Submit(ctx context.Context, formVersionID, userID uuid.UUID, at time.Time) (bool, error) {
	n, err := r.q.SubmitEventFormDelivery(ctx, postgres.SubmitEventFormDeliveryParams{FormVersionID: formVersionID, UserID: userID, SubmittedAt: pgtype.Timestamptz{Time: at, Valid: true}})
	return n == 1, err
}

// Accept, Return and Waive are the organizer's decisions; false when the state of the delivery does not fit.
func (r *Repository) Accept(ctx context.Context, formVersionID, userID, by uuid.UUID, at time.Time) (bool, error) {
	n, err := r.q.AcceptEventFormDelivery(ctx, postgres.AcceptEventFormDeliveryParams{FormVersionID: formVersionID, UserID: userID, By: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, At: pgtype.Timestamptz{Time: at, Valid: true}})
	return n == 1, err
}

func (r *Repository) Return(ctx context.Context, formVersionID, userID, by uuid.UUID, at time.Time, reason string) (bool, error) {
	n, err := r.q.ReturnEventFormDelivery(ctx, postgres.ReturnEventFormDeliveryParams{FormVersionID: formVersionID, UserID: userID, By: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, At: pgtype.Timestamptz{Time: at, Valid: true}, Reason: pgtype.Text{String: reason, Valid: true}})
	return n == 1, err
}

func (r *Repository) Waive(ctx context.Context, formVersionID, userID, by uuid.UUID, at time.Time, reason string) (bool, error) {
	n, err := r.q.WaiveEventFormDelivery(ctx, postgres.WaiveEventFormDeliveryParams{FormVersionID: formVersionID, UserID: userID, By: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, At: pgtype.Timestamptz{Time: at, Valid: true}, Reason: pgtype.Text{String: reason, Valid: true}})
	return n == 1, err
}

func afterOrMark(a eventFormModel.AfterDeadline) eventFormModel.AfterDeadline {
	if a == "" {
		return eventFormModel.AfterDeadlineMark
	}
	return a
}

func timestamptzOf(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

// ListAssignments lists the delivery rules of a form, oldest first.
func (r *Repository) ListAssignments(ctx context.Context, eventID, formID uuid.UUID) ([]Assignment, error) {
	rows, err := r.q.ListEventFormAssignmentsOfForm(ctx, postgres.ListEventFormAssignmentsOfFormParams{EventID: eventID, FormID: formID})
	if err != nil {
		return nil, err
	}
	out := make([]Assignment, 0, len(rows))
	for _, row := range rows {
		value, convErr := assignmentToDomain(row)
		if convErr != nil {
			return nil, convErr
		}
		out = append(out, value)
	}
	return out, nil
}

// GetAssignment reads one delivery rule of a form of the event.
func (r *Repository) GetAssignment(ctx context.Context, eventID, formID, id uuid.UUID) (Assignment, error) {
	row, err := r.q.GetEventFormAssignmentOfForm(ctx, postgres.GetEventFormAssignmentOfFormParams{ID: id, EventID: eventID, FormID: formID})
	if err != nil {
		return Assignment{}, err
	}
	return assignmentToDomain(row)
}

// Impact counts the admitted people whose delivery of the rule still holds, and their teams.
func (r *Repository) Impact(ctx context.Context, assignmentID uuid.UUID) (people, teams int, err error) {
	row, err := r.q.CountEventFormAssignmentImpact(ctx, assignmentID)
	if err != nil {
		return 0, 0, err
	}
	return int(row.People), int(row.Teams), nil
}

// SetBlocks switches the gates of a rule on or off; false when the rule is not there.
func (r *Repository) SetBlocks(ctx context.Context, eventID, formID, id uuid.UUID, enabled bool, at time.Time) (bool, error) {
	n, err := r.q.SetEventFormAssignmentBlocks(ctx, postgres.SetEventFormAssignmentBlocksParams{ID: id, EventID: eventID, FormID: formID, BlocksEnabled: enabled, UpdatedAt: at})
	return n == 1, err
}

func keySet(keys []string) map[string]bool {
	if len(keys) == 0 {
		return nil
	}
	set := make(map[string]bool, len(keys))
	for _, key := range keys {
		set[key] = true
	}
	return set
}

// RegistrationSensitiveKeys is the keys of the sensitive questions of the registration form (every version).
func (r *Repository) RegistrationSensitiveKeys(ctx context.Context, eventID uuid.UUID) (map[string]bool, error) {
	keys, err := r.q.ListEventRegistrationSensitiveKeys(ctx, eventID)
	return keySet(keys), err
}

// TeamSensitiveKeys is the keys of the sensitive questions of the team fields.
func (r *Repository) TeamSensitiveKeys(ctx context.Context, eventID uuid.UUID) (map[string]bool, error) {
	keys, err := r.q.ListEventTeamSensitiveKeys(ctx, eventID)
	return keySet(keys), err
}

// FormSensitiveKeys is the keys of the sensitive questions of a form (every version).
func (r *Repository) FormSensitiveKeys(ctx context.Context, formID uuid.UUID) (map[string]bool, error) {
	keys, err := r.q.ListEventFormSensitiveKeys(ctx, formID)
	return keySet(keys), err
}

func subjectOrPerson(s eventFormModel.Subject) eventFormModel.Subject {
	if s == "" {
		return eventFormModel.SubjectPerson
	}
	return s
}

// SubjectOf is who the requirement of an assignment is for.
func (r *Repository) SubjectOf(ctx context.Context, assignmentID uuid.UUID) (eventFormModel.Subject, error) {
	value, err := r.q.GetEventFormAssignmentSubject(ctx, assignmentID)
	if err != nil {
		return "", err
	}
	return eventFormModel.Subject(value), nil
}

// PropagateToTeam gives the other members of the team of userID the state of their delivery of a requirement of the team.
func (r *Repository) PropagateToTeam(ctx context.Context, formVersionID, userID uuid.UUID) error {
	_, err := r.q.PropagateEventFormDeliveryToTeam(ctx, postgres.PropagateEventFormDeliveryToTeamParams{FormVersionID: formVersionID, UserID: userID})
	return err
}
