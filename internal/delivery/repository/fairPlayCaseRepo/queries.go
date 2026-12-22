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
	UpsertFairPlayCase(context.Context, postgres.UpsertFairPlayCaseParams) (postgres.UpsertFairPlayCaseRow, error)
	DeleteFairPlayCaseFacts(context.Context, uuid.UUID) error
	CreateFairPlayCaseFact(context.Context, postgres.CreateFairPlayCaseFactParams) error
	AddFairPlayCaseTeam(context.Context, postgres.AddFairPlayCaseTeamParams) error
	ListFairPlayCases(context.Context, postgres.ListFairPlayCasesParams) ([]postgres.ListFairPlayCasesRow, error)
	GetFairPlayCase(context.Context, postgres.GetFairPlayCaseParams) (postgres.GetFairPlayCaseRow, error)
	DecideFairPlayCase(context.Context, postgres.DecideFairPlayCaseParams) (uuid.UUID, error)
	ListFairPlayCaseTeamIDs(context.Context, uuid.UUID) ([]postgres.ListFairPlayCaseTeamIDsRow, error)
	ListFairPlayTimeline(context.Context, postgres.ListFairPlayTimelineParams) ([]postgres.ListFairPlayTimelineRow, error)
}
