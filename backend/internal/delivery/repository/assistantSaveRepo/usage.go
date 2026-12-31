package assistantSaveRepo

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// Usage counts the new chats and the saves of a period [from, to).
func (r *Repository) Usage(ctx context.Context, from, to time.Time) (assistantModel.Usage, error) {
	chats, err := r.q.CountAssistantSessionsCreated(ctx, postgres.CountAssistantSessionsCreatedParams{FromAt: from, ToAt: to})
	if err != nil {
		return assistantModel.Usage{}, err
	}
	saved, err := r.q.CountAssistantSaved(ctx, postgres.CountAssistantSavedParams{FromAt: from, ToAt: to})
	if err != nil {
		return assistantModel.Usage{}, err
	}
	failures, err := r.q.ListAssistantSaveFailures(ctx, postgres.ListAssistantSaveFailuresParams{FromAt: from, ToAt: to})
	if err != nil {
		return assistantModel.Usage{}, err
	}
	out := assistantModel.Usage{NewChats: chats, Saved: saved.Saved, Authors: saved.Authors, NotSaved: make([]assistantModel.UsageFailure, 0, len(failures))}
	for _, row := range failures {
		out.NotSaved = append(out.NotSaved, assistantModel.UsageFailure{Code: int(row.FailureCode), Count: row.Total})
	}
	return out, nil
}
