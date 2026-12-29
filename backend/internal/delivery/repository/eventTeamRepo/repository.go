// Package eventTeamRepo maps the EventTeam aggregate to generated PostgreSQL
// queries and keeps pg/sqlc details out of use cases.
package eventTeamRepo

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

type Queries interface {
	ListEventTeamErasedKeys(ctx context.Context, eventID uuid.UUID) ([]postgres.ListEventTeamErasedKeysRow, error)
	fieldPolicyQueries
	ListEventTeamsTable(ctx context.Context, arg postgres.ListEventTeamsTableParams) ([]postgres.ListEventTeamsTableRow, error)
	CountEventTeamsTable(ctx context.Context, arg postgres.CountEventTeamsTableParams) (int64, error)
	CreateEventTeam(ctx context.Context, arg postgres.CreateEventTeamParams) (postgres.EventTeam, error)
	GetModeratorsTeam(ctx context.Context, eventID uuid.UUID) (postgres.EventTeam, error)
	GetEventTeamByID(ctx context.Context, arg postgres.GetEventTeamByIDParams) (postgres.EventTeam, error)
	GetEventTeamByJoinCode(ctx context.Context, arg postgres.GetEventTeamByJoinCodeParams) (postgres.EventTeam, error)
	GetEventTeamForParticipant(ctx context.Context, arg postgres.GetEventTeamForParticipantParams) (postgres.EventTeam, error)
	CountEventTeams(ctx context.Context, eventID uuid.UUID) (int64, error)
	CountEventTeamsFiltered(ctx context.Context, arg postgres.CountEventTeamsFilteredParams) (int64, error)
	CountApprovedEventTeams(ctx context.Context, eventID uuid.UUID) (int64, error)
	ListEventTeams(ctx context.Context, arg postgres.ListEventTeamsParams) ([]postgres.ListEventTeamsRow, error)
	GetEventTeamAdmitted(ctx context.Context, arg postgres.GetEventTeamAdmittedParams) (bool, error)
	GetEventTeamFormed(ctx context.Context, arg postgres.GetEventTeamFormedParams) (bool, error)
	FormEventTeam(ctx context.Context, arg postgres.FormEventTeamParams) (int64, error)
	ListUnformedEventTeams(ctx context.Context, eventID uuid.UUID) ([]postgres.ListUnformedEventTeamsRow, error)
	GetEventTeamVisible(ctx context.Context, arg postgres.GetEventTeamVisibleParams) (bool, error)
	SetEventTeamStanding(ctx context.Context, arg postgres.SetEventTeamStandingParams) (int64, error)
	GetEventTeamStanding(ctx context.Context, arg postgres.GetEventTeamStandingParams) (postgres.GetEventTeamStandingRow, error)
	GetEventTeamStandingForShare(ctx context.Context, arg postgres.GetEventTeamStandingForShareParams) (postgres.GetEventTeamStandingForShareRow, error)
	SetEventTeamHidden(ctx context.Context, arg postgres.SetEventTeamHiddenParams) (int64, error)
	GetEventMinTeamSize(ctx context.Context, eventID uuid.UUID) (int32, error)
	ListEventTeamsLosingAdmission(ctx context.Context, arg postgres.ListEventTeamsLosingAdmissionParams) ([]postgres.ListEventTeamsLosingAdmissionRow, error)
	DeleteEventTeam(ctx context.Context, arg postgres.DeleteEventTeamParams) (int64, error)
	UpdateEventTeam(ctx context.Context, arg postgres.UpdateEventTeamParams) (int64, error)
	TryAddEventTeamMember(ctx context.Context, arg postgres.TryAddEventTeamMemberParams) (int64, error)
	TryRemoveEventTeamMember(ctx context.Context, arg postgres.TryRemoveEventTeamMemberParams) (int64, error)
	GetEventTeamFieldConfig(ctx context.Context, eventID uuid.UUID) (postgres.EventTeamFieldConfig, error)
	UpsertEventTeamFieldConfig(ctx context.Context, arg postgres.UpsertEventTeamFieldConfigParams) (postgres.EventTeamFieldConfig, error)
	GetEventTeamExtraFields(ctx context.Context, arg postgres.GetEventTeamExtraFieldsParams) ([]byte, error)
	UpdateEventTeamExtraFields(ctx context.Context, arg postgres.UpdateEventTeamExtraFieldsParams) (int64, error)
	CountEventTeamsAnsweredAny(ctx context.Context, arg postgres.CountEventTeamsAnsweredAnyParams) (int64, error)
	RemoveEventTeamAnswers(ctx context.Context, arg postgres.RemoveEventTeamAnswersParams) (int64, error)
	ReleaseEventTeamAnswerFiles(ctx context.Context, arg postgres.ReleaseEventTeamAnswerFilesParams) (int64, error)
	GetEventTeamByName(ctx context.Context, arg postgres.GetEventTeamByNameParams) (postgres.EventTeam, error)
}

func (r *Repository) GetFieldConfig(ctx context.Context, eventID uuid.UUID) (eventFormModel.Form, error) {
	row, err := r.q.GetEventTeamFieldConfig(ctx, eventID)
	if err != nil {
		return eventFormModel.Form{}, err
	}
	var form eventFormModel.Form
	if err = json.Unmarshal(row.Document, &form.Document); err != nil {
		return eventFormModel.Form{}, err
	}
	form.Version, form.Enabled, form.Required = row.Version, row.Enabled, row.Required
	form.RequireExisting, form.BlockSubmissions = row.RequireExisting, row.BlockSubmissions
	return form, nil
}

// FieldConfigUpdatedAt is the moment the team fields were last published: the version a client reads and sends back.
func (r *Repository) FieldConfigUpdatedAt(ctx context.Context, eventID uuid.UUID) (time.Time, error) {
	row, err := r.q.GetEventTeamFieldConfig(ctx, eventID)
	if err != nil {
		return time.Time{}, err
	}
	return row.UpdatedAt, nil
}

func (r *Repository) PutFieldConfig(ctx context.Context, eventID uuid.UUID, form eventFormModel.Form, now time.Time) (eventFormModel.Form, error) {
	document, err := json.Marshal(form.Document)
	if err != nil {
		return eventFormModel.Form{}, err
	}
	row, err := r.q.UpsertEventTeamFieldConfig(ctx, postgres.UpsertEventTeamFieldConfigParams{
		EventID: eventID, Enabled: form.Enabled, Required: form.Required, Document: document, UpdatedAt: now,
		RequireExisting: form.RequireExisting, BlockSubmissions: form.BlockSubmissions,
	})
	if err != nil {
		return eventFormModel.Form{}, err
	}
	form.Version = row.Version
	return form, nil
}

// ErasedFields returns, per team that has any, the team questions whose answers were erased and not given again.
func (r *Repository) ErasedFields(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID][]string, error) {
	rows, err := r.q.ListEventTeamErasedKeys(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID][]string, len(rows))
	for _, row := range rows {
		out[row.ID] = row.ErasedKeys
	}
	return out, nil
}

func (r *Repository) GetExtraFields(ctx context.Context, eventID, teamID uuid.UUID) (map[string]any, error) {
	encoded, err := r.q.GetEventTeamExtraFields(ctx, postgres.GetEventTeamExtraFieldsParams{EventID: eventID, TeamID: teamID})
	if err != nil {
		return nil, err
	}
	var values map[string]any
	if err = json.Unmarshal(encoded, &values); err != nil {
		return nil, err
	}
	return values, nil
}

func (r *Repository) UpdateExtraFields(ctx context.Context, eventID, teamID uuid.UUID, values map[string]any) (int64, error) {
	encoded, err := json.Marshal(values)
	if err != nil {
		return 0, err
	}
	return r.q.UpdateEventTeamExtraFields(ctx, postgres.UpdateEventTeamExtraFieldsParams{
		EventID: eventID, TeamID: teamID, ExtraFields: encoded,
	})
}

// SaveExtraFields stores the answers together with the number of required
// fields they leave unfilled.
func (r *Repository) SaveExtraFields(ctx context.Context, eventID, teamID uuid.UUID, values map[string]any, missing int32) (int64, error) {
	encoded, err := json.Marshal(values)
	if err != nil {
		return 0, err
	}
	return r.q.UpdateEventTeamExtraFields(ctx, postgres.UpdateEventTeamExtraFieldsParams{
		EventID: eventID, TeamID: teamID, ExtraFields: encoded, FieldsMissing: pgtype.Int4{Int32: missing, Valid: true},
	})
}

func (r *Repository) Delete(ctx context.Context, eventID, teamID uuid.UUID) (int64, error) {
	return r.q.DeleteEventTeam(ctx, postgres.DeleteEventTeamParams{ID: teamID, EventID: eventID})
}

func (r *Repository) TryRemoveMember(ctx context.Context, eventID, teamID uuid.UUID, now time.Time) (int64, error) {
	return r.q.TryRemoveEventTeamMember(ctx, postgres.TryRemoveEventTeamMemberParams{
		ID: teamID, EventID: eventID, UpdatedAt: now,
	})
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

func (r *Repository) Create(ctx context.Context, team eventTeamModel.EventTeam) (eventTeamModel.EventTeam, error) {
	row, err := r.q.CreateEventTeam(ctx, toCreateParams(team))
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) GetByID(ctx context.Context, eventID, teamID uuid.UUID) (eventTeamModel.EventTeam, error) {
	// The team of the organisers is left out of the ordinary read; a request made for it reads it.
	if participantModel.PlaysFor(ctx, eventID, teamID) {
		row, err := r.q.GetModeratorsTeam(ctx, eventID)
		if err != nil {
			return eventTeamModel.EventTeam{}, err
		}
		return ToDomain(row), nil
	}
	row, err := r.q.GetEventTeamByID(ctx, postgres.GetEventTeamByIDParams{ID: teamID, EventID: eventID})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) GetByJoinCode(ctx context.Context, eventID uuid.UUID, joinCode string) (eventTeamModel.EventTeam, error) {
	row, err := r.q.GetEventTeamByJoinCode(ctx, postgres.GetEventTeamByJoinCodeParams{EventID: eventID, JoinCode: joinCode})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) GetForParticipant(ctx context.Context, eventID, userID uuid.UUID) (eventTeamModel.EventTeam, error) {
	row, err := r.q.GetEventTeamForParticipant(ctx, postgres.GetEventTeamForParticipantParams{EventID: eventID, UserID: userID})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return ToDomain(row), nil
}

// ListedTeam is the management list shape: the aggregate plus its extra
// field answers and the admission computed by the SQL rule.
type ListedTeam struct {
	Team        eventTeamModel.EventTeam
	ExtraFields map[string]any
	Admitted    bool
	// FieldsMissing is how many required team fields are unfilled.
	FieldsMissing int32
}

// List returns a keyset page ordered by (created_at, id) DESC. A non-empty
// search matches the team name; admission < 0 means any, 1 admitted, 0 not;
// fieldFilters is a JSON array of team answer filters.
func (r *Repository) List(ctx context.Context, eventID uuid.UUID, search string, admission int32, fieldFilters []byte, cursorCreatedAt time.Time, cursorID uuid.UUID, limit int32) ([]ListedTeam, error) {
	rows, err := r.q.ListEventTeams(ctx, postgres.ListEventTeamsParams{EventID: eventID, Search: search, AdmissionFilter: admission, FieldFilters: jsonArray(fieldFilters), CursorCreatedAt: cursorCreatedAt, CursorID: cursorID, LimitVal: limit})
	if err != nil {
		return nil, err
	}
	out := make([]ListedTeam, 0, len(rows))
	for _, row := range rows {
		fields := map[string]any{}
		if len(row.EventTeam.ExtraFields) > 0 {
			if err = json.Unmarshal(row.EventTeam.ExtraFields, &fields); err != nil {
				return nil, err
			}
		}
		out = append(out, ListedTeam{Team: ToDomain(row.EventTeam), ExtraFields: fields, Admitted: row.Admitted, FieldsMissing: row.EventTeam.FieldsMissing})
	}
	return out, nil
}

// Admitted evaluates the SQL admission rule (event_team_admitted) for one team.
func (r *Repository) Admitted(ctx context.Context, eventID, teamID uuid.UUID) (bool, error) {
	return r.q.GetEventTeamAdmitted(ctx, postgres.GetEventTeamAdmittedParams{ID: teamID, EventID: eventID})
}

// Formed evaluates the SQL formation rule (event_team_formed) for one team.
func (r *Repository) Formed(ctx context.Context, eventID, teamID uuid.UUID) (bool, error) {
	return r.q.GetEventTeamFormed(ctx, postgres.GetEventTeamFormedParams{ID: teamID, EventID: eventID})
}

// Form stores the formation; false means the team was already formed (or gone).
func (r *Repository) Form(ctx context.Context, eventID, teamID uuid.UUID, by *uuid.UUID, at time.Time) (bool, error) {
	affected, err := r.q.FormEventTeam(ctx, postgres.FormEventTeamParams{ID: teamID, EventID: eventID, FormedAt: pgtype.Timestamptz{Time: at, Valid: true}, FormedBy: toNullUUID(by)})
	return affected > 0, err
}

// Unformed lists the regular teams whose roster is still open, with what the size limits look at.
func (r *Repository) Unformed(ctx context.Context, eventID uuid.UUID) ([]eventTeamModel.EventTeam, error) {
	rows, err := r.q.ListUnformedEventTeams(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]eventTeamModel.EventTeam, 0, len(rows))
	for _, row := range rows {
		out = append(out, eventTeamModel.EventTeam{ID: row.ID, EventID: eventID, Name: row.Name, MemberCount: row.MemberCount, AdmittedManually: row.AdmittedManually, AdmissionLocked: row.AdmissionLocked})
	}
	return out, nil
}

// Visible evaluates the one results visibility rule (event_team_visible) for a team.
func (r *Repository) Visible(ctx context.Context, eventID, teamID uuid.UUID) (bool, error) {
	return r.q.GetEventTeamVisible(ctx, postgres.GetEventTeamVisibleParams{ID: teamID, EventID: eventID})
}

// SetHidden flips the results visibility of a team; it reports whether the
// stored flag changed (false: already in that state, a moderators team or gone).
func (r *Repository) SetHidden(ctx context.Context, eventID, teamID uuid.UUID, hidden bool, now time.Time) (bool, error) {
	affected, err := r.q.SetEventTeamHidden(ctx, postgres.SetEventTeamHiddenParams{ID: teamID, EventID: eventID, Hidden: hidden, UpdatedAt: now})
	return affected > 0, err
}

func (r *Repository) MinTeamSize(ctx context.Context, eventID uuid.UUID) (int32, error) {
	return r.q.GetEventMinTeamSize(ctx, eventID)
}

// TeamSize is a team by its name, number of members and captain.
type TeamSize struct {
	Name      string
	Members   int32
	CaptainID uuid.UUID
}

// LosingAdmission lists the teams that are ready now and would not be with the new limits; it reads the limits still
// saved, so it is asked before the change is written.
func (r *Repository) LosingAdmission(ctx context.Context, eventID uuid.UUID, minTeamSize, maxTeamSize int32) ([]TeamSize, error) {
	rows, err := r.q.ListEventTeamsLosingAdmission(ctx, postgres.ListEventTeamsLosingAdmissionParams{EventID: eventID, MinTeamSize: minTeamSize, MaxTeamSize: maxTeamSize})
	if err != nil {
		return nil, err
	}
	out := make([]TeamSize, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamSize{Name: row.Name, Members: row.MemberCount, CaptainID: row.CaptainID})
	}
	return out, nil
}

func (r *Repository) Count(ctx context.Context, eventID uuid.UUID) (int64, error) {
	return r.q.CountEventTeams(ctx, eventID)
}

// CountMatching mirrors List's search, admission and field filters.
func (r *Repository) CountMatching(ctx context.Context, eventID uuid.UUID, search string, admission int32, fieldFilters []byte) (int64, error) {
	return r.q.CountEventTeamsFiltered(ctx, postgres.CountEventTeamsFilteredParams{EventID: eventID, Search: search, AdmissionFilter: admission, FieldFilters: jsonArray(fieldFilters)})
}

// jsonArray defaults a missing filter list to an empty JSON array.
func jsonArray(raw []byte) []byte {
	if len(raw) == 0 {
		return []byte("[]")
	}
	return raw
}

func (r *Repository) CountApproved(ctx context.Context, eventID uuid.UUID) (int64, error) {
	return r.q.CountApprovedEventTeams(ctx, eventID)
}

func (r *Repository) Update(ctx context.Context, team eventTeamModel.EventTeam, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.UpdateEventTeam(ctx, postgres.UpdateEventTeamParams{
		ID: team.ID, EventID: team.EventID, Name: team.Name, JoinCode: team.JoinCode, JoinCodeExpiresAt: toTimestamptz(team.JoinCodeExpiresAt),
		CaptainID: team.CaptainID, Hidden: team.Hidden, MemberCount: team.MemberCount,
		AdmittedManually: team.AdmittedManually, AdmissionLocked: team.AdmissionLocked,
		UpdatedAt: team.UpdatedAt, ExpectedUpdatedAt: expectedUpdatedAt,
	})
}

func (r *Repository) TryAddMember(ctx context.Context, eventID, teamID uuid.UUID, maxTeamSize int32, now time.Time) (int64, error) {
	return r.q.TryAddEventTeamMember(ctx, postgres.TryAddEventTeamMemberParams{
		ID: teamID, EventID: eventID, MaxTeamSize: maxTeamSize, UpdatedAt: now,
	})
}

func toCreateParams(team eventTeamModel.EventTeam) postgres.CreateEventTeamParams {
	return postgres.CreateEventTeamParams{
		ID: team.ID, EventID: team.EventID, Name: team.Name, JoinCode: team.JoinCode,
		CaptainID: team.CaptainID, Hidden: team.Hidden, MemberCount: team.MemberCount,
		CreatedAt: team.CreatedAt, UpdatedAt: team.UpdatedAt,
		Individual: team.Individual, AdmittedManually: team.AdmittedManually, AdmissionLocked: team.AdmissionLocked,
		FormedAt: toTimestamptz(team.FormedAt),
	}
}

func boolPtr(v pgtype.Bool) *bool {
	if !v.Valid {
		return nil
	}
	b := v.Bool
	return &b
}

// SetStanding writes the standing the jury gave a team (suspended, excluded) and the hidden flag that goes with it. It reports
// whether the team exists and is not the moderators team.
func (r *Repository) SetStanding(ctx context.Context, eventID, teamID uuid.UUID, suspendedAt, excludedAt *time.Time, hidden bool, hiddenBefore *bool, now time.Time) (bool, error) {
	before := pgtype.Bool{}
	if hiddenBefore != nil {
		before = pgtype.Bool{Bool: *hiddenBefore, Valid: true}
	}
	affected, err := r.q.SetEventTeamStanding(ctx, postgres.SetEventTeamStandingParams{ID: teamID, EventID: eventID,
		SuspendedAt: toTimestamptz(suspendedAt), ExcludedAt: toTimestamptz(excludedAt), Hidden: hidden, HiddenBeforeExclusion: before, UpdatedAt: now})
	return affected > 0, err
}

// Standing reads the standing the jury gave a team; only SuspendedAt and ExcludedAt of the result are filled.
func (r *Repository) Standing(ctx context.Context, eventID, teamID uuid.UUID) (eventTeamModel.EventTeam, error) {
	row, err := r.q.GetEventTeamStanding(ctx, postgres.GetEventTeamStandingParams{ID: teamID, EventID: eventID})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return eventTeamModel.EventTeam{ID: teamID, EventID: eventID, SuspendedAt: fromTimestamptz(row.SuspendedAt), ExcludedAt: fromTimestamptz(row.ExcludedAt)}, nil
}

// StandingForShare is Standing with the row of the team locked against a decision of the jury until the transaction ends.
func (r *Repository) StandingForShare(ctx context.Context, eventID, teamID uuid.UUID) (eventTeamModel.EventTeam, error) {
	row, err := r.q.GetEventTeamStandingForShare(ctx, postgres.GetEventTeamStandingForShareParams{ID: teamID, EventID: eventID})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return eventTeamModel.EventTeam{ID: teamID, EventID: eventID, SuspendedAt: fromTimestamptz(row.SuspendedAt), ExcludedAt: fromTimestamptz(row.ExcludedAt)}, nil
}

func ToDomain(row postgres.EventTeam) eventTeamModel.EventTeam {
	return eventTeamModel.EventTeam{
		ID: row.ID, EventID: row.EventID, Name: row.Name, JoinCode: row.JoinCode, JoinCodeExpiresAt: fromTimestamptz(row.JoinCodeExpiresAt),
		CaptainID: row.CaptainID, Hidden: row.Hidden, MemberCount: row.MemberCount,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		Individual: row.Individual, AdmittedManually: row.AdmittedManually, AdmissionLocked: row.AdmissionLocked,
		Moderators: row.Moderators,
		FormedAt:   fromTimestamptz(row.FormedAt), FormedBy: fromNullUUID(row.FormedBy),
		SuspendedAt: fromTimestamptz(row.SuspendedAt), ExcludedAt: fromTimestamptz(row.ExcludedAt), HiddenBeforeExclusion: boolPtr(row.HiddenBeforeExclusion),
	}
}

// GetByName finds a team by its per-event unique name.
func (r *Repository) GetByName(ctx context.Context, eventID uuid.UUID, name string) (eventTeamModel.EventTeam, error) {
	row, err := r.q.GetEventTeamByName(ctx, postgres.GetEventTeamByNameParams{EventID: eventID, Name: name})
	if err != nil {
		return eventTeamModel.EventTeam{}, err
	}
	return ToDomain(row), nil
}

// TableQuery is one page of the manage teams table (offset mode): Filters is
// a JSON array for event_answers_match_all over the team document and
// SortKey one of its keys.
type TableQuery struct {
	EventID  uuid.UUID
	Search   string
	Filters  []byte
	SortKey  string
	SortDesc bool
	Limit    int32
	Offset   int32
	// HideEmails: the caller does not see the addresses in full (an observer); @captain carries the captain's masked.
	HideEmails bool
}

func (r *Repository) ListTable(ctx context.Context, q TableQuery) ([]ListedTeam, error) {
	dir := "asc"
	if q.SortDesc {
		dir = "desc"
	}
	rows, err := r.q.ListEventTeamsTable(ctx, postgres.ListEventTeamsTableParams{
		EventID: q.EventID, Search: q.Search, Filters: jsonArray(q.Filters), SortDir: dir, SortKey: q.SortKey,
		OffsetVal: q.Offset, LimitVal: q.Limit, HideEmails: q.HideEmails,
	})
	if err != nil {
		return nil, err
	}
	out := make([]ListedTeam, 0, len(rows))
	for _, row := range rows {
		fields := map[string]any{}
		if len(row.EventTeam.ExtraFields) > 0 {
			if err = json.Unmarshal(row.EventTeam.ExtraFields, &fields); err != nil {
				return nil, err
			}
		}
		out = append(out, ListedTeam{Team: ToDomain(row.EventTeam), ExtraFields: fields, Admitted: row.Admitted, FieldsMissing: row.EventTeam.FieldsMissing})
	}
	return out, nil
}

// CountTable mirrors ListTable's filters.
func (r *Repository) CountTable(ctx context.Context, q TableQuery) (int64, error) {
	return r.q.CountEventTeamsTable(ctx, postgres.CountEventTeamsTableParams{EventID: q.EventID, Search: q.Search, Filters: jsonArray(q.Filters), HideEmails: q.HideEmails})
}

func toTimestamptz(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

func fromTimestamptz(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	at := t.Time
	return &at
}

func toNullUUID(id *uuid.UUID) uuid.NullUUID {
	if id == nil || *id == uuid.Nil {
		return uuid.NullUUID{}
	}
	return uuid.NullUUID{UUID: *id, Valid: true}
}

func fromNullUUID(id uuid.NullUUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	v := id.UUID
	return &v
}

// AnsweredAny counts the teams that answered one of the questions.
func (r *Repository) AnsweredAny(ctx context.Context, eventID uuid.UUID, keys []string) (int64, error) {
	return r.q.CountEventTeamsAnsweredAny(ctx, postgres.CountEventTeamsAnsweredAnyParams{EventID: eventID, Keys: keys})
}

// RemoveAnswers deletes the answers to the questions, and the files uploaded to them, from every team of the event.
func (r *Repository) RemoveAnswers(ctx context.Context, eventID uuid.UUID, keys []string) error {
	if _, err := r.q.RemoveEventTeamAnswers(ctx, postgres.RemoveEventTeamAnswersParams{EventID: eventID, Keys: keys}); err != nil {
		return err
	}
	_, err := r.q.ReleaseEventTeamAnswerFiles(ctx, postgres.ReleaseEventTeamAnswerFilesParams{EventID: eventID, Keys: keys})
	return err
}
