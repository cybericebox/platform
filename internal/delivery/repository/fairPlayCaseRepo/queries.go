// Package fairPlayCaseRepo names what the use case needs of the database for the cases of fair play (migration 0276).
package fairPlayCaseRepo

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
)

type Queries interface {
	ListFairPlayCaseEventsToScan(context.Context, postgres.ListFairPlayCaseEventsToScanParams) ([]postgres.ListFairPlayCaseEventsToScanRow, error)
	MarkFairPlayCaseScanned(context.Context, postgres.MarkFairPlayCaseScannedParams) error
	ListFairPlayForeignFlagHits(context.Context, uuid.UUID) ([]postgres.ListFairPlayForeignFlagHitsRow, error)
	ListFairPlaySharedWrongAnswers(context.Context, uuid.UUID) ([]postgres.ListFairPlaySharedWrongAnswersRow, error)
	GetLatestFairPlayCaseByKey(context.Context, postgres.GetLatestFairPlayCaseByKeyParams) (postgres.GetLatestFairPlayCaseByKeyRow, error)
	CreateFairPlayCase(context.Context, postgres.CreateFairPlayCaseParams) error
	RefreshFairPlayCase(context.Context, postgres.RefreshFairPlayCaseParams) error
	WithdrawFairPlayCases(context.Context, postgres.WithdrawFairPlayCasesParams) (int64, error)
	CreateFairPlayDecision(context.Context, postgres.CreateFairPlayDecisionParams) error
	GetLastFairPlayDecision(context.Context, uuid.UUID) (postgres.GetLastFairPlayDecisionRow, error)
	ReviseFairPlayCase(context.Context, postgres.ReviseFairPlayCaseParams) (uuid.UUID, error)
	DeleteFairPlayCaseFacts(context.Context, uuid.UUID) error
	CreateFairPlayCaseFact(context.Context, postgres.CreateFairPlayCaseFactParams) error
	AddFairPlayCaseTeam(context.Context, postgres.AddFairPlayCaseTeamParams) error
	ListFairPlayCases(context.Context, postgres.ListFairPlayCasesParams) ([]postgres.ListFairPlayCasesRow, error)
	GetFairPlayCase(context.Context, postgres.GetFairPlayCaseParams) (postgres.GetFairPlayCaseRow, error)
	DecideFairPlayCase(context.Context, postgres.DecideFairPlayCaseParams) (uuid.UUID, error)
	ListFairPlayCaseTeamIDs(context.Context, uuid.UUID) ([]postgres.ListFairPlayCaseTeamIDsRow, error)
	ListFairPlayTimeline(context.Context, postgres.ListFairPlayTimelineParams) ([]postgres.ListFairPlayTimelineRow, error)
}
