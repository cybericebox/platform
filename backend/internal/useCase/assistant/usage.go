package assistant

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	platformAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/platformAnalytics"
)

// UsageStore counts the use of the assistant.
type UsageStore interface {
	Usage(ctx context.Context, from, to time.Time) (assistantModel.Usage, error)
}

// UsageView is the summary of a period. ChatsSince is set when the period starts before the places of chats are kept:
// the new chats are then counted from it on.
type UsageView struct {
	Period     platformAnalyticsModel.Period
	ChatsSince *time.Time
	assistantModel.Usage
	// Models is what the models were used for; nil while nothing was ever read of it (a brain that does not tell).
	Models *ModelUsageView
}

// ModelUsageView is the use of the models in the period. Incomplete: some of its days lost events. ReadAt is the last read.
type ModelUsageView struct {
	Incomplete bool
	ReadAt     time.Time
	Rows       []assistantModel.ModelUsageRow
}

// Usage counts new chats and what was saved out of them; a missing from is all time, a missing to is now.
func (u *UseCase) Usage(ctx context.Context, from, to *time.Time) (UsageView, error) {
	now := time.Now()
	period, err := platformAnalyticsModel.NewPeriod(from, to, now)
	if err != nil {
		return UsageView{}, err
	}
	out := UsageView{Period: period, Usage: assistantModel.Usage{NotSaved: []assistantModel.UsageFailure{}}}
	if kept := now.Add(-sessionKept).UTC(); period.From.Before(kept) {
		out.ChatsSince = &kept
	}
	if out.Models, err = u.modelsUsed(ctx, period.From, period.To); err != nil {
		return UsageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the use of the models").Err()
	}
	if u.usage == nil {
		return out, nil
	}
	if out.Usage, err = u.usage.Usage(ctx, period.From, period.To); err != nil {
		return UsageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the use of the assistant").Err()
	}
	return out, nil
}

func (u *UseCase) modelsUsed(ctx context.Context, from, to time.Time) (*ModelUsageView, error) {
	if u.modelUsage == nil {
		return nil, nil
	}
	mark, found, err := u.modelUsage.Mark(ctx)
	if err != nil || !found {
		return nil, err
	}
	rows, incomplete, err := u.modelUsage.Sum(ctx, from, to)
	if err != nil {
		return nil, err
	}
	return &ModelUsageView{Incomplete: incomplete, ReadAt: mark.ReadAt, Rows: rows}, nil
}
