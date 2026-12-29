package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// HintUnlockQuery is one page of the log of the hint unlocks. Sort is time (default, newest first), team, task, hint,
// openedBy or cost; Cursor is the NextCursor of the page before, of the same sort.
type HintUnlockQuery struct {
	TeamID, ParticipantID, ChallengeID *uuid.UUID
	From, To                           *time.Time
	Search, SortBy, Cursor             string
	Ascending                          bool
	PageSize                           int
}

// hintUnlockHintLength is the length of the hint id that starts the cursor key.
const hintUnlockHintLength = 36

var hintUnlockSorts = map[string]bool{"time": true, "team": true, "task": true, "hint": true, "openedBy": true, "cost": true}

// ListHintUnlocksPage is ListHintUnlocks read page by page: filtered and sorted in the database. It answers the page,
// the cursor of the next one ("" on the last) and how many unlocks the filters match.
func (u *EventUseCase) ListHintUnlocksPage(ctx context.Context, eventID uuid.UUID, q HintUnlockQuery) ([]HintUnlockView, string, int64, error) {
	if q.SortBy == "" {
		q.SortBy = "time"
	}
	if !hintUnlockSorts[q.SortBy] {
		return nil, "", 0, ErrListQueryInvalid
	}
	limit := q.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	cursor, err := pagination.DecodeSortCursor(q.Cursor, q.SortBy, !q.Ascending)
	if err != nil {
		return nil, "", 0, ErrListQueryInvalid
	}
	var after *teamChallengeRepo.HintUnlockAfter
	if cursor != nil {
		if len(cursor.Key) < hintUnlockHintLength {
			return nil, "", 0, ErrListQueryInvalid
		}
		hintID, parseErr := uuid.FromString(cursor.Key[:hintUnlockHintLength])
		if parseErr != nil {
			return nil, "", 0, ErrListQueryInvalid
		}
		after = &teamChallengeRepo.HintUnlockAfter{Key: cursor.Key[hintUnlockHintLength:], HintID: hintID, TeamChallengeID: cursor.ID}
	}
	filter := teamChallengeRepo.HintUnlockFilter{EventID: eventID, TeamID: nullUUID(q.TeamID), ParticipantID: nullUUID(q.ParticipantID),
		ChallengeID: nullUUID(q.ChallengeID), From: q.From, To: q.To, Search: q.Search}
	rows, total, err := u.teamChallenges.EventUnlocksPage(ctx, filter, q.SortBy, !q.Ascending, after, int32(limit+1)) //nolint:gosec // bounded page size
	if err != nil {
		return nil, "", 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list hint unlocks").Err()
	}
	next := ""
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		next = pagination.SortCursor{By: q.SortBy, Desc: !q.Ascending, Key: last.HintID.String() + last.SortKey, ID: last.TeamChallengeID}.Encode()
	}
	out := make([]HintUnlockView, 0, len(rows))
	for _, row := range rows {
		out = append(out, hintUnlockView(row.HintUnlock))
	}
	return out, next, total, nil
}

func hintUnlockView(row teamChallengeRepo.HintUnlock) HintUnlockView {
	var by *uuid.UUID
	if row.UnlockedBy.Valid {
		id := row.UnlockedBy.UUID
		by = &id
	}
	return HintUnlockView{TeamID: row.EventTeamID, TeamName: row.TeamName, EventChallengeID: row.EventChallengeID, ChallengeName: row.ChallengeName,
		HintID: row.HintID, HintIndex: row.HintIndex, UnlockedBy: by, UnlockedByName: row.UnlockedByName, UnlockedAt: row.UnlockedAt, Cost: row.Cost}
}

func nullUUID(id *uuid.UUID) uuid.NullUUID {
	if id == nil {
		return uuid.NullUUID{}
	}
	return uuid.NullUUID{UUID: *id, Valid: true}
}
