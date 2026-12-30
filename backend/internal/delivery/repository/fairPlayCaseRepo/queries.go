// Package fairPlayCaseRepo names what the use case needs of the database for the cases of fair play (migration 0276).
package fairPlayCaseRepo

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

type Queries interface {
	ListFairPlayCaseEventsToScan(context.Context, postgres.ListFairPlayCaseEventsToScanParams) ([]postgres.ListFairPlayCaseEventsToScanRow, error)
	MarkFairPlayCaseScanned(context.Context, postgres.MarkFairPlayCaseScannedParams) error
	ListFairPlayForeignFlagHits(context.Context, uuid.UUID) ([]postgres.ListFairPlayForeignFlagHitsRow, error)
	GetFairPlayCaseByKey(context.Context, postgres.GetFairPlayCaseByKeyParams) (postgres.GetFairPlayCaseByKeyRow, error)
	CreateFairPlayCase(context.Context, postgres.CreateFairPlayCaseParams) error
	RefreshFairPlayCase(context.Context, postgres.RefreshFairPlayCaseParams) error
	WithdrawFairPlayCases(context.Context, postgres.WithdrawFairPlayCasesParams) (int64, error)
	CreateFairPlayDecision(context.Context, postgres.CreateFairPlayDecisionParams) error
	GetFairPlayDecisionTargets(context.Context, uuid.UUID) (postgres.GetFairPlayDecisionTargetsRow, error)
	MarkFairPlayCaseNotified(context.Context, postgres.MarkFairPlayCaseNotifiedParams) (int64, error)
	LockEventTeamForReport(context.Context, postgres.LockEventTeamForReportParams) (uuid.UUID, error)
	CountOpenFairPlayReportsOfTeam(context.Context, uuid.UUID) (int32, error)
	CreateFairPlayReport(context.Context, postgres.CreateFairPlayReportParams) error
	ListFairPlayReports(context.Context, postgres.ListFairPlayReportsParams) ([]postgres.ListFairPlayReportsRow, error)
	ListFairPlayReportsPage(context.Context, postgres.ListFairPlayReportsPageParams) ([]postgres.ListFairPlayReportsPageRow, error)
	CountFairPlayReportsPage(context.Context, postgres.CountFairPlayReportsPageParams) (int64, error)
	ListFairPlayCasesPage(context.Context, postgres.ListFairPlayCasesPageParams) ([]postgres.ListFairPlayCasesPageRow, error)
	CountFairPlayCasesPage(context.Context, postgres.CountFairPlayCasesPageParams) (int64, error)
	GetFairPlayReport(context.Context, postgres.GetFairPlayReportParams) (postgres.GetFairPlayReportRow, error)
	AnswerFairPlayReport(context.Context, postgres.AnswerFairPlayReportParams) (uuid.UUID, error)
	LinkFairPlayReportCase(context.Context, postgres.LinkFairPlayReportCaseParams) (int64, error)
	ListOwnFairPlayReports(context.Context, postgres.ListOwnFairPlayReportsParams) ([]postgres.ListOwnFairPlayReportsRow, error)
	EventChallengeInEvent(context.Context, postgres.EventChallengeInEventParams) (bool, error)
	GetLatestDecidedFairPlayCaseOfTeam(context.Context, postgres.GetLatestDecidedFairPlayCaseOfTeamParams) (postgres.GetLatestDecidedFairPlayCaseOfTeamRow, error)
	GetEventTeamStandingForShare(context.Context, postgres.GetEventTeamStandingForShareParams) (postgres.GetEventTeamStandingForShareRow, error)
	CountFairPlayDecisionsInForce(context.Context, postgres.CountFairPlayDecisionsInForceParams) (int32, error)
	CountFairPlayAppealsOfCase(context.Context, postgres.CountFairPlayAppealsOfCaseParams) (int32, error)
	LockFairPlayReport(context.Context, postgres.LockFairPlayReportParams) (uuid.UUID, error)
	ListEventJuryCandidates(context.Context, uuid.UUID) ([]uuid.UUID, error)
	GetEventTeamLabForChallenge(context.Context, postgres.GetEventTeamLabForChallengeParams) (postgres.EventTeamLab, error)
	MarkFairPlayReportNotified(context.Context, postgres.MarkFairPlayReportNotifiedParams) (int64, error)
	ReviseFairPlayCase(context.Context, postgres.ReviseFairPlayCaseParams) (uuid.UUID, error)
	DeleteFairPlayCaseFacts(context.Context, uuid.UUID) error
	CreateFairPlayCaseFact(context.Context, postgres.CreateFairPlayCaseFactParams) error
	AddFairPlayCaseTeam(context.Context, postgres.AddFairPlayCaseTeamParams) error
	ListFairPlayCases(context.Context, postgres.ListFairPlayCasesParams) ([]postgres.ListFairPlayCasesRow, error)
	GetFairPlayCase(context.Context, postgres.GetFairPlayCaseParams) (postgres.GetFairPlayCaseRow, error)
	DecideFairPlayCase(context.Context, postgres.DecideFairPlayCaseParams) (uuid.UUID, error)
	ListFairPlayCaseTeamIDs(context.Context, uuid.UUID) ([]postgres.ListFairPlayCaseTeamIDsRow, error)
	ListFairPlayCaseEvents(context.Context, postgres.ListFairPlayCaseEventsParams) ([]postgres.ListFairPlayCaseEventsRow, error)
	ListFairPlayCasePeople(context.Context, postgres.ListFairPlayCasePeopleParams) ([]postgres.ListFairPlayCasePeopleRow, error)
	ListFairPlayTeams(context.Context, uuid.UUID) ([]postgres.ListFairPlayTeamsRow, error)
}
