// Package eventStageRepo maps event stages to PostgreSQL.
package eventStageRepo

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

type Queries interface {
	GetEventPartNamesShown(ctx context.Context, eventID uuid.UUID) (bool, error)
	CreateEventStage(ctx context.Context, arg postgres.CreateEventStageParams) (postgres.EventStage, error)
	GetEventStage(ctx context.Context, arg postgres.GetEventStageParams) (postgres.EventStage, error)
	ListEventStages(ctx context.Context, eventID uuid.UUID) ([]postgres.EventStage, error)
	UpdateEventStage(ctx context.Context, arg postgres.UpdateEventStageParams) (postgres.EventStage, error)
	DeleteEventStage(ctx context.Context, arg postgres.DeleteEventStageParams) (int64, error)
	CountEventStageSets(ctx context.Context, stageID uuid.NullUUID) (int32, error)
	ListEventStageTeams(ctx context.Context, arg postgres.ListEventStageTeamsParams) ([]postgres.ListEventStageTeamsRow, error)
	DeleteEventStageTeams(ctx context.Context, arg postgres.DeleteEventStageTeamsParams) error
	AddEventStageTeams(ctx context.Context, arg postgres.AddEventStageTeamsParams) (int64, error)
	ListEventTeamsInStage(ctx context.Context, arg postgres.ListEventTeamsInStageParams) ([]postgres.ListEventTeamsInStageRow, error)
	ListTeamsThatTookPartInStage(ctx context.Context, arg postgres.ListTeamsThatTookPartInStageParams) ([]postgres.ListTeamsThatTookPartInStageRow, error)
	ListEventStagesExcludingTeam(ctx context.Context, arg postgres.ListEventStagesExcludingTeamParams) ([]uuid.UUID, error)
	SetEventStageParticipantsMode(ctx context.Context, arg postgres.SetEventStageParticipantsModeParams) (int64, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

func (r *Repository) Create(ctx context.Context, s eventModel.Stage) (eventModel.Stage, error) {
	row, err := r.q.CreateEventStage(ctx, postgres.CreateEventStageParams{LabRetentionMinutes: minutes(s.LabRetentionMinutes), ID: s.ID, EventID: s.EventID, Name: s.Name, OpensAt: s.OpensAt,
		ClosesAt: s.ClosesAt, OpensWithEvent: s.OpensWithEvent, ClosesWithEvent: s.ClosesWithEvent, Kind: int16(s.Kind), StartMode: int16(s.StartMode),
		CountdownSeconds: int32(s.CountdownSeconds), KeepReadable: s.KeepReadable, RatingWeight: int16(s.RatingWeight), CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt})
	if err != nil {
		return eventModel.Stage{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) Get(ctx context.Context, eventID, id uuid.UUID) (eventModel.Stage, error) {
	row, err := r.q.GetEventStage(ctx, postgres.GetEventStageParams{ID: id, EventID: eventID})
	if err != nil {
		return eventModel.Stage{}, err
	}
	return ToDomain(row), nil
}

// NamesShown is the organizer's choice to name the parts before they open; off for an event without settings.
func (r *Repository) NamesShown(ctx context.Context, eventID uuid.UUID) (bool, error) {
	shown, err := r.q.GetEventPartNamesShown(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return shown, err
}

// List returns the event's stages in time order.
func (r *Repository) List(ctx context.Context, eventID uuid.UUID) ([]eventModel.Stage, error) {
	rows, err := r.q.ListEventStages(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]eventModel.Stage, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

func (r *Repository) Update(ctx context.Context, s eventModel.Stage) (eventModel.Stage, error) {
	return r.update(ctx, s, StageGuard{})
}

// StageGuard are the conditions the statement of a write of the button adds, all judged by the database.
type StageGuard struct {
	// Cancel: more than a second is left before T0.
	Cancel bool
	// ExpectedUpdatedAt: the row is still the one that was read (nil: not checked).
	ExpectedUpdatedAt *time.Time
	// RequireUnpressed: the part has not been pressed (a press); RequireOpen: its end is still ahead (an extension).
	RequireUnpressed, RequireOpen bool
}

// UpdateGuarded writes a part under the guard; no row written is pgx.ErrNoRows (a lost race, a late cancel, an end that
// has passed): the caller reads again to tell which.
func (r *Repository) UpdateGuarded(ctx context.Context, s eventModel.Stage, g StageGuard) (eventModel.Stage, error) {
	return r.update(ctx, s, g)
}

func (r *Repository) update(ctx context.Context, s eventModel.Stage, g StageGuard) (eventModel.Stage, error) {
	row, err := r.q.UpdateEventStage(ctx, postgres.UpdateEventStageParams{LabRetentionMinutes: minutes(s.LabRetentionMinutes), ID: s.ID, EventID: s.EventID, Name: s.Name, OpensAt: s.OpensAt,
		ClosesAt: s.ClosesAt, OpensWithEvent: s.OpensWithEvent, ClosesWithEvent: s.ClosesWithEvent, Kind: int16(s.Kind), StartMode: int16(s.StartMode),
		StartedAt: ts(s.StartedAt), PlannedOpensAt: ts(s.PlannedOpensAt), PlannedClosesAt: ts(s.PlannedClosesAt), ClosedEarlyFrom: ts(s.ClosedEarlyFrom), CountdownSeconds: int32(s.CountdownSeconds),
		KeepReadable: s.KeepReadable, RatingWeight: int16(s.RatingWeight), ParticipantsMode: int16(s.ParticipantsMode), SolvesVisibility: text(s.SolvesVisibility), ShowOwnPoints: flag(s.ShowOwnPoints),
		TeamDetail: text(s.TeamDetail), Cancel: g.Cancel, ExpectedUpdatedAt: ts(g.ExpectedUpdatedAt), RequireUnpressed: g.RequireUnpressed, RequireOpen: g.RequireOpen, UpdatedAt: s.UpdatedAt})
	if err != nil {
		return eventModel.Stage{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) Delete(ctx context.Context, eventID, id uuid.UUID) (int64, error) {
	return r.q.DeleteEventStage(ctx, postgres.DeleteEventStageParams{ID: id, EventID: eventID})
}

// CountSets is how many sets still point at the stage.
func (r *Repository) CountSets(ctx context.Context, id uuid.UUID) (int, error) {
	n, err := r.q.CountEventStageSets(ctx, uuid.NullUUID{UUID: id, Valid: true})
	return int(n), err
}

func ToDomain(row postgres.EventStage) eventModel.Stage {
	var retention *int32
	if row.LabRetentionMinutes.Valid {
		n := row.LabRetentionMinutes.Int32
		retention = &n
	}
	return eventModel.Stage{LabRetentionMinutes: retention, ID: row.ID, EventID: row.EventID, Name: row.Name, OpensAt: row.OpensAt, ClosesAt: row.ClosesAt,
		Kind: eventModel.StageKind(row.Kind), StartMode: eventModel.StartMode(row.StartMode), StartedAt: tp(row.StartedAt),
		PlannedOpensAt: tp(row.PlannedOpensAt), PlannedClosesAt: tp(row.PlannedClosesAt), ClosedEarlyFrom: tp(row.ClosedEarlyFrom), CountdownSeconds: int(row.CountdownSeconds),
		ParticipantsMode: eventModel.ParticipantsMode(row.ParticipantsMode), KeepReadable: row.KeepReadable, RatingWeight: int(row.RatingWeight),
		SolvesVisibility: sp(row.SolvesVisibility), ShowOwnPoints: bp(row.ShowOwnPoints), TeamDetail: sp(row.TeamDetail),
		OpensWithEvent: row.OpensWithEvent, ClosesWithEvent: row.ClosesWithEvent, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}

func ts(v *time.Time) pgtype.Timestamptz {
	if v == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *v, Valid: true}
}

func tp(v pgtype.Timestamptz) *time.Time {
	if !v.Valid {
		return nil
	}
	t := v.Time
	return &t
}

func text(v *string) pgtype.Text {
	if v == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *v, Valid: true}
}

func sp(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	s := v.String
	return &s
}

func flag(v *bool) pgtype.Bool {
	if v == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *v, Valid: true}
}

func bp(v pgtype.Bool) *bool {
	if !v.Valid {
		return nil
	}
	b := v.Bool
	return &b
}

func minutes(v *int32) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *v, Valid: true}
}

// TeamRef is a team with its name.
type TeamRef struct {
	ID   uuid.UUID
	Name string
}

// ChosenTeam is a team of the list of a part, with who added it and why.
type ChosenTeam struct {
	TeamRef
	AddedAt time.Time
	AddedBy *uuid.UUID
	// ReasonCode is manual | took_part | all_of_part; Note is the organizer's own text.
	ReasonCode string
	Note       string
}

// Teams is the list of chosen teams of a part.
func (r *Repository) Teams(ctx context.Context, eventID, stageID uuid.UUID) ([]ChosenTeam, error) {
	rows, err := r.q.ListEventStageTeams(ctx, postgres.ListEventStageTeamsParams{StageID: stageID, EventID: eventID})
	if err != nil {
		return nil, err
	}
	out := make([]ChosenTeam, 0, len(rows))
	for _, row := range rows {
		c := ChosenTeam{TeamRef: TeamRef{ID: row.TeamID, Name: row.Name}, AddedAt: row.AddedAt, ReasonCode: row.ReasonCode, Note: row.Note}
		if row.AddedBy.Valid {
			id := row.AddedBy.UUID
			c.AddedBy = &id
		}
		out = append(out, c)
	}
	return out, nil
}

// ReplaceTeams makes the list of the part exactly the given teams (moderators' teams and teams of other events are
// ignored by the statement) and sets the mode of the part.
func (r *Repository) ReplaceTeams(ctx context.Context, eventID, stageID uuid.UUID, mode eventModel.ParticipantsMode, teams []uuid.UUID, by uuid.UUID, reasonCode, note string, now time.Time) (int64, error) {
	if err := r.q.DeleteEventStageTeams(ctx, postgres.DeleteEventStageTeamsParams{StageID: stageID, EventID: eventID}); err != nil {
		return 0, err
	}
	var added int64
	if len(teams) > 0 {
		n, err := r.q.AddEventStageTeams(ctx, postgres.AddEventStageTeamsParams{StageID: stageID, EventID: eventID,
			AddedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, AddedAt: now, ReasonCode: reasonCode, Note: note, TeamIds: teams})
		if err != nil {
			return 0, err
		}
		added = n
	}
	_, err := r.q.SetEventStageParticipantsMode(ctx, postgres.SetEventStageParticipantsModeParams{ParticipantsMode: int16(mode), UpdatedAt: now, ID: stageID, EventID: eventID})
	return added, err
}

// TeamsIn is every team the part includes now.
func (r *Repository) TeamsIn(ctx context.Context, eventID, stageID uuid.UUID) ([]TeamRef, error) {
	rows, err := r.q.ListEventTeamsInStage(ctx, postgres.ListEventTeamsInStageParams{EventID: eventID, StageID: stageID})
	if err != nil {
		return nil, err
	}
	out := make([]TeamRef, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamRef{ID: row.TeamID, Name: row.Name})
	}
	return out, nil
}

// TookPart is the teams that sent an answer to a task of the part.
func (r *Repository) TookPart(ctx context.Context, eventID, stageID uuid.UUID) ([]TeamRef, error) {
	rows, err := r.q.ListTeamsThatTookPartInStage(ctx, postgres.ListTeamsThatTookPartInStageParams{EventID: eventID, StageID: uuid.NullUUID{UUID: stageID, Valid: true}})
	if err != nil {
		return nil, err
	}
	out := make([]TeamRef, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamRef{ID: row.TeamID, Name: row.Name})
	}
	return out, nil
}

// Excluding is the parts of the event the team is not in.
func (r *Repository) Excluding(ctx context.Context, eventID, teamID uuid.UUID) ([]uuid.UUID, error) {
	return r.q.ListEventStagesExcludingTeam(ctx, postgres.ListEventStagesExcludingTeamParams{EventID: eventID, TeamID: teamID})
}
