// Package signalRepo reads the stamps behind the signals of the participants.
package signalRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// Queries is the narrow slice of the sqlc Querier this repository needs.
type Queries interface {
	GetEventBoardStamp(ctx context.Context, arg postgres.GetEventBoardStampParams) (string, error)
	GetEventVisibleSolvesStamp(ctx context.Context, arg postgres.GetEventVisibleSolvesStampParams) (string, error)
	GetEventSetupStamp(ctx context.Context, eventID uuid.UUID) (string, error)
	GetEventStaffStamps(ctx context.Context, eventID uuid.UUID) (postgres.GetEventStaffStampsRow, error)
	ListEventJoinStamps(ctx context.Context, arg postgres.ListEventJoinStampsParams) ([]postgres.ListEventJoinStampsRow, error)
	ListEventTeamStamps(ctx context.Context, arg postgres.ListEventTeamStampsParams) ([]postgres.ListEventTeamStampsRow, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Board is the stamp of the tasks every participant's board lists at the moment.
func (r *Repository) Board(ctx context.Context, eventID uuid.UUID, at time.Time) (string, error) {
	return r.q.GetEventBoardStamp(ctx, postgres.GetEventBoardStampParams{EventID: eventID, At: at})
}

// VisibleSolves is the stamp of the solves of the visible teams, only those before the cutoff when there is one.
func (r *Repository) VisibleSolves(ctx context.Context, eventID uuid.UUID, cutoff *time.Time) (string, error) {
	params := postgres.GetEventVisibleSolvesStampParams{EventID: eventID}
	if cutoff != nil {
		params.Cutoff = pgtype.Timestamptz{Time: *cutoff, Valid: true}
	}
	return r.q.GetEventVisibleSolvesStamp(ctx, params)
}

// Staff is the stamps of the organisers' lists: the people with their teams, the labs, the form deliveries.
func (r *Repository) Staff(ctx context.Context, eventID uuid.UUID) (postgres.GetEventStaffStampsRow, error) {
	return r.q.GetEventStaffStamps(ctx, eventID)
}

// Setup is the stamp of what the preparation of an event is made of.
func (r *Repository) Setup(ctx context.Context, eventID uuid.UUID) (string, error) {
	return r.q.GetEventSetupStamp(ctx, eventID)
}

// Join is the stamp of each user's own place in the event; a user with none has no entry.
func (r *Repository) Join(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID) (map[uuid.UUID]string, error) {
	rows, err := r.q.ListEventJoinStamps(ctx, postgres.ListEventJoinStampsParams{EventID: eventID, UserIds: userIDs})
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]string, len(rows))
	for _, row := range rows {
		out[row.UserID] = row.Stamp
	}
	return out, nil
}

// Teams is the stamp of each of the teams.
func (r *Repository) Teams(ctx context.Context, eventID uuid.UUID, teamIDs []uuid.UUID) (map[uuid.UUID]string, error) {
	rows, err := r.q.ListEventTeamStamps(ctx, postgres.ListEventTeamStampsParams{EventID: eventID, TeamIds: teamIDs})
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]string, len(rows))
	for _, row := range rows {
		out[row.TeamID] = row.Stamp
	}
	return out, nil
}
