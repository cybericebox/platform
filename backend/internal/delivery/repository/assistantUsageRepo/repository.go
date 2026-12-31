// Package assistantUsageRepo keeps the summed use of the models of Cyber Brain.
package assistantUsageRepo

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

type (
	Queries interface {
		GetAssistantModelUsageMark(context.Context) (postgres.GetAssistantModelUsageMarkRow, error)
		MoveAssistantModelUsageMark(context.Context, postgres.MoveAssistantModelUsageMarkParams) (int64, error)
		AddAssistantModelUsage(context.Context, postgres.AddAssistantModelUsageParams) error
		AddAssistantModelUsageGap(context.Context, pgtype.Date) error
		SumAssistantModelUsage(context.Context, postgres.SumAssistantModelUsageParams) ([]postgres.SumAssistantModelUsageRow, error)
		CountAssistantModelUsageGaps(context.Context, postgres.CountAssistantModelUsageGapsParams) (int64, error)
	}

	Repository struct {
		q   Queries
		uow postgres.IUnitOfWorker[Queries]
	}
)

func date(t time.Time) pgtype.Date { return pgtype.Date{Time: t, Valid: true} }

func New(q Queries, uow postgres.IUnitOfWorker[Queries]) *Repository {
	return &Repository{q: q, uow: uow}
}

// Mark reads how far the events are read; found is false before the first read.
func (r *Repository) Mark(ctx context.Context) (assistantModel.ModelUsageMark, bool, error) {
	row, err := r.q.GetAssistantModelUsageMark(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return assistantModel.ModelUsageMark{}, false, nil
	}
	if err != nil {
		return assistantModel.ModelUsageMark{}, false, err
	}
	return assistantModel.ModelUsageMark{Source: row.Source, Mark: row.Mark, ReadAt: row.ReadAt}, true, nil
}

// Add adds what was read and moves the mark from where it was read to next, together. When the mark is not there any
// more (another reader took the same events) nothing changes.
func (r *Repository) Add(ctx context.Context, from, next assistantModel.ModelUsageMark, batch assistantModel.ModelUsageBatch) error {
	txCtx, tx, unit, err := r.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	moved, err := tx.MoveAssistantModelUsageMark(txCtx, postgres.MoveAssistantModelUsageMarkParams{
		Source: next.Source, Mark: next.Mark, ReadAt: next.ReadAt, FromSource: from.Source, FromMark: from.Mark,
	})
	if err != nil || moved == 0 {
		return err
	}
	for key, sum := range batch.Usage {
		if err = tx.AddAssistantModelUsage(txCtx, postgres.AddAssistantModelUsageParams{
			Day: date(key.Day), Endpoint: key.Endpoint, RoleKey: key.RoleKey, Model: key.Model,
			Calls: sum.Calls, FailedCalls: sum.FailedCalls, CallsWithoutTokens: sum.CallsWithoutTokens,
			InputTokens: sum.InputTokens, CachedInputTokens: sum.CachedInputTokens, OutputTokens: sum.OutputTokens,
			Cost: sum.Cost, CostedCalls: sum.CostedCalls, UnpricedInputTokens: sum.UnpricedInputTokens,
			UnpricedCachedInputTokens: sum.UnpricedCachedInputTokens, UnpricedOutputTokens: sum.UnpricedOutputTokens,
		}); err != nil {
			return err
		}
	}
	for _, day := range batch.Gaps {
		if err = tx.AddAssistantModelUsageGap(txCtx, date(day)); err != nil {
			return err
		}
	}
	return unit.Save()
}

// Sum gives the sums of [from, to), and whether some days of it lost events.
func (r *Repository) Sum(ctx context.Context, from, to time.Time) ([]assistantModel.ModelUsageRow, bool, error) {
	rows, err := r.q.SumAssistantModelUsage(ctx, postgres.SumAssistantModelUsageParams{FromDay: date(from), ToDay: date(to)})
	if err != nil {
		return nil, false, err
	}
	gaps, err := r.q.CountAssistantModelUsageGaps(ctx, postgres.CountAssistantModelUsageGapsParams{FromDay: date(from), ToDay: date(to)})
	if err != nil {
		return nil, false, err
	}
	out := make([]assistantModel.ModelUsageRow, 0, len(rows))
	for _, row := range rows {
		out = append(out, assistantModel.ModelUsageRow{Endpoint: row.Endpoint, RoleKey: row.RoleKey, Model: row.Model, ModelUsage: assistantModel.ModelUsage{
			Calls: row.Calls, FailedCalls: row.FailedCalls, CallsWithoutTokens: row.CallsWithoutTokens,
			InputTokens: row.InputTokens, CachedInputTokens: row.CachedInputTokens, OutputTokens: row.OutputTokens,
			Cost: row.Cost, CostedCalls: row.CostedCalls,
		}})
	}
	return out, gaps > 0, nil
}
