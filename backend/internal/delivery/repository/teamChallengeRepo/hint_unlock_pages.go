package teamChallengeRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// HintUnlockFilter narrows one page of the hint unlocks of an event; an empty field does not narrow.
type HintUnlockFilter struct {
	EventID                            uuid.UUID
	TeamID, ParticipantID, ChallengeID uuid.NullUUID
	From, To                           *time.Time
	Search                             string
}

// HintUnlockAfter is the last row of the page before: its sort key, hint and team task.
type HintUnlockAfter struct {
	Key                     string
	HintID, TeamChallengeID uuid.UUID
}

// HintUnlockRow is one row of a page with its sort key.
type HintUnlockRow struct {
	HintUnlock
	SortKey string
}

// EventUnlocksPage lists one page of the hint unlocks sorted by `sortBy` and the number of all that match.
func (r *Repository) EventUnlocksPage(ctx context.Context, f HintUnlockFilter, sortBy string, desc bool, after *HintUnlockAfter, limit int32) ([]HintUnlockRow, int64, error) {
	arg := postgres.ListEventHintUnlocksPageParams{SortBy: sortBy, EventID: f.EventID, TeamID: f.TeamID, ParticipantID: f.ParticipantID,
		ChallengeID: f.ChallengeID, Search: f.Search, FirstPage: after == nil, Descending: desc, LimitVal: limit}
	if f.From != nil {
		arg.FromAt = pgtype.Timestamptz{Time: *f.From, Valid: true}
	}
	if f.To != nil {
		arg.ToAt = pgtype.Timestamptz{Time: *f.To, Valid: true}
	}
	if after != nil {
		arg.AfterKey, arg.AfterHint, arg.AfterTeamChallenge = after.Key, after.HintID, after.TeamChallengeID
	}
	rows, err := r.q.ListEventHintUnlocksPage(ctx, arg)
	if err != nil {
		return nil, 0, err
	}
	out := make([]HintUnlockRow, 0, len(rows))
	var total int64
	for _, row := range rows {
		total = row.Total
		out = append(out, HintUnlockRow{SortKey: row.SortKey, HintUnlock: HintUnlock{TeamChallengeID: row.TeamChallengeID,
			EventChallengeID: row.EventChallengeID, EventTeamID: row.EventTeamID, HintID: row.HintID, UnlockedBy: row.UnlockedBy,
			UnlockedByName: row.UnlockedByName, UnlockedAt: row.UnlockedAt, Cost: row.Cost, TeamName: row.TeamName,
			ChallengeName: row.ChallengeName, HintIndex: int(row.HintIndex)}})
	}
	return out, total, nil
}
