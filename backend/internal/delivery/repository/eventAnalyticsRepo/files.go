package eventAnalyticsRepo

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// FileQueries are the statements of the archive of an event.
type FileQueries interface {
	ListEventFileParticipants(context.Context, uuid.UUID) ([]postgres.ListEventFileParticipantsRow, error)
	ListEventFileAttempts(context.Context, postgres.ListEventFileAttemptsParams) ([]postgres.ListEventFileAttemptsRow, error)
	ListEventFileHints(context.Context, uuid.UUID) ([]postgres.ListEventFileHintsRow, error)
	ListEventFileFormAnswers(context.Context, uuid.UUID) ([]postgres.ListEventFileFormAnswersRow, error)
	ListFairPlayCases(context.Context, postgres.ListFairPlayCasesParams) ([]postgres.ListFairPlayCasesRow, error)
}

type (
	FileParticipant struct {
		UserID, TeamID        uuid.UUID
		Name, Email, TeamName string
	}

	FileAttempt struct {
		At                       time.Time
		TeamName, Name, TaskName string
		Answer                   string
		Correct                  bool
		// Decision is 0 without one, 1 accepted, 2 rejected.
		Decision  int32
		Reason    string
		DecidedAt time.Time
	}

	FileHint struct {
		At                       time.Time
		TeamName, Name, TaskName string
		Cost                     int64
	}

	FileFormAnswer struct {
		UserID, VersionID uuid.UUID
		Answers           map[string]any
	}

	FileCase struct {
		Rule, Level, Status string
		OpenedAt            time.Time
		DecidedAt           *time.Time
		// Outcome is nil while the case has none.
		Outcome *int16
		Teams   []string
	}
)

func (r *Repository) FileParticipants(ctx context.Context, eventID uuid.UUID) ([]FileParticipant, error) {
	rows, err := r.q.ListEventFileParticipants(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]FileParticipant, 0, len(rows))
	for _, row := range rows {
		out = append(out, FileParticipant{UserID: row.UserID, TeamID: row.TeamID, Name: row.Name, Email: row.Email, TeamName: row.TeamName})
	}
	return out, nil
}

// FileAttempts lists the answers with their text and decisions, at most limit: only for a reader of answers.
func (r *Repository) FileAttempts(ctx context.Context, eventID uuid.UUID, limit int32) ([]FileAttempt, error) {
	rows, err := r.q.ListEventFileAttempts(ctx, postgres.ListEventFileAttemptsParams{EventID: eventID, RowLimit: limit})
	if err != nil {
		return nil, err
	}
	out := make([]FileAttempt, 0, len(rows))
	for _, row := range rows {
		out = append(out, FileAttempt{At: row.ReceivedAt, TeamName: row.TeamName, Name: row.Name, TaskName: row.TaskName, Answer: row.Answer,
			Correct: row.EffectiveCorrect, Decision: row.Decision, Reason: row.DecisionReason, DecidedAt: row.DecidedAt})
	}
	return out, nil
}

func (r *Repository) FileHints(ctx context.Context, eventID uuid.UUID) ([]FileHint, error) {
	rows, err := r.q.ListEventFileHints(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]FileHint, 0, len(rows))
	for _, row := range rows {
		out = append(out, FileHint{At: row.UnlockedAt, TeamName: row.TeamName, Name: row.Name, TaskName: row.TaskName, Cost: row.Cost})
	}
	return out, nil
}

// FileFormAnswers reads the latest registration answers; an unreadable document is left out.
func (r *Repository) FileFormAnswers(ctx context.Context, eventID uuid.UUID) ([]FileFormAnswer, error) {
	rows, err := r.q.ListEventFileFormAnswers(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]FileFormAnswer, 0, len(rows))
	for _, row := range rows {
		answers := map[string]any{}
		if json.Unmarshal(row.Answers, &answers) != nil {
			continue
		}
		out = append(out, FileFormAnswer{UserID: row.UserID, VersionID: row.FormVersionID, Answers: answers})
	}
	return out, nil
}

// FileCases lists the fair play cases but the withdrawn ones.
func (r *Repository) FileCases(ctx context.Context, eventID uuid.UUID, limit int32) ([]FileCase, error) {
	rows, err := r.q.ListFairPlayCases(ctx, postgres.ListFairPlayCasesParams{EventID: eventID, RowLimit: limit})
	if err != nil {
		return nil, err
	}
	out := make([]FileCase, 0, len(rows))
	for _, row := range rows {
		item := FileCase{Rule: row.Rule, Level: row.Level, Status: row.Status, OpenedAt: row.OpenedAt}
		if row.DecidedAt.Valid {
			at := row.DecidedAt.Time
			item.DecidedAt = &at
		}
		if row.Outcome.Valid {
			outcome := row.Outcome.Int16
			item.Outcome = &outcome
		}
		var teams []struct {
			Name string `json:"name"`
		}
		if err := json.Unmarshal(row.Teams, &teams); err != nil {
			return nil, err
		}
		for _, team := range teams {
			item.Teams = append(item.Teams, team.Name)
		}
		out = append(out, item)
	}
	return out, nil
}
