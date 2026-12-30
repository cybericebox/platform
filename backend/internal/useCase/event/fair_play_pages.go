package event

// The organiser's tables of fair play: one page of rows with the number of all that match, so nothing stays out of
// reach however many there are.

import (
	"context"
	"encoding/json"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model"
)

// FairPlayTableQuery is what a table asks; an empty field means no filter. Sort "" is the list's own order.
type FairPlayTableQuery struct {
	Statuses, Rules, Kinds []string
	TeamID                 uuid.UUID
	Search                 string
	Sort                   TableSort
	Page, PageSize         int
	// JuryView: see FairPlayReportFilter.
	JuryView bool
}

var (
	fairPlayCaseSorts   = map[string]bool{"": true, "teams": true, "facts": true, "opened": true}
	fairPlayReportSorts = map[string]bool{"": true, "team": true, "created": true}
)

// ListFairPlayCasesPage is one page of the cases.
func (u *EventUseCase) ListFairPlayCasesPage(ctx context.Context, eventID uuid.UUID, q FairPlayTableQuery) ([]FairPlayCaseView, int64, error) {
	if !fairPlayCaseSorts[q.Sort.Key] {
		return nil, 0, ErrListQueryInvalid
	}
	page, size := tablePage(q.Page, q.PageSize)
	params := postgres.ListFairPlayCasesPageParams{EventID: eventID, Statuses: q.Statuses, Rules: q.Rules, TeamID: q.TeamID, Search: q.Search,
		SortKey: q.Sort.Key, SortDesc: q.Sort.Desc, RowLimit: int32(size), RowOffset: int32((page - 1) * size)}
	total, err := u.repo.CountFairPlayCasesPage(ctx, postgres.CountFairPlayCasesPageParams{EventID: eventID, Statuses: q.Statuses, Rules: q.Rules, TeamID: q.TeamID, Search: q.Search})
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to count fair play cases").Err()
	}
	rows, err := u.repo.ListFairPlayCasesPage(ctx, params)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list fair play cases").Err()
	}
	out := make([]FairPlayCaseView, 0, len(rows))
	for _, r := range rows {
		teams, tErr := decodeCaseTeams(r.Teams)
		if tErr != nil {
			return nil, 0, model.ErrPlatform.WithError(tErr).WithMessage("Failed to read the teams of a case").Err()
		}
		var first struct {
			NoAccess bool   `json:"no_access"`
			NoLab    bool   `json:"no_lab"`
			Kind     string `json:"kind"`
		}
		if err = json.Unmarshal(r.FirstPayload, &first); err != nil {
			return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to read a fact of a case").Err()
		}
		view := FairPlayCaseView{ID: r.ID, Rule: r.Rule, Level: r.Level, Status: r.Status, Sequence: int(r.Sequence), PreviousID: nullableUUID(r.PreviousCaseID), OpenedAt: r.OpenedAt, UpdatedAt: r.UpdatedAt,
			Outcome: intPtr(r.Outcome), DecidedAt: timePtr(r.DecidedAt), Teams: teams, FactCount: int(r.FactCount),
			ChallengeName: r.ChallengeName, HappenedAt: r.HappenedAt, NoAccess: first.NoAccess, NoLab: first.NoLab, ReportKind: first.Kind, AuthorName: r.AuthorName}
		if r.ChallengeID != uuid.Nil {
			view.ChallengeID = &r.ChallengeID
		}
		out = append(out, view)
	}
	return out, total, nil
}

// ListFairPlayReportsPage is one page of the reports.
func (u *EventUseCase) ListFairPlayReportsPage(ctx context.Context, eventID uuid.UUID, q FairPlayTableQuery) ([]FairPlayReportView, int64, error) {
	if !fairPlayReportSorts[q.Sort.Key] {
		return nil, 0, ErrListQueryInvalid
	}
	page, size := tablePage(q.Page, q.PageSize)
	total, err := u.repo.CountFairPlayReportsPage(ctx, postgres.CountFairPlayReportsPageParams{EventID: eventID, Kinds: q.Kinds, Statuses: q.Statuses, TeamID: q.TeamID, TiedOnly: q.JuryView, Search: q.Search})
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to count the reports").Err()
	}
	rows, err := u.repo.ListFairPlayReportsPage(ctx, postgres.ListFairPlayReportsPageParams{EventID: eventID, Kinds: q.Kinds, Statuses: q.Statuses, TeamID: q.TeamID, TiedOnly: q.JuryView, Search: q.Search,
		SortKey: q.Sort.Key, SortDesc: q.Sort.Desc, RowLimit: int32(size), RowOffset: int32((page - 1) * size)})
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list the reports").Err()
	}
	out := make([]FairPlayReportView, 0, len(rows))
	for _, r := range rows {
		out = append(out, FairPlayReportView{ID: r.ID, TeamID: r.TeamID, TeamName: r.TeamName, Kind: r.Kind, ChallengeID: nullableUUID(r.ChallengeID), CaseID: nullableUUID(r.CaseID),
			Body: r.Body, Context: r.Context, Status: r.Status, Answer: r.Answer, AnsweredBy: nullableUUID(r.AnsweredBy), AnsweredAt: timePtr(r.AnsweredAt),
			OpenedCaseID: nullableUUID(r.OpenedCaseID), CreatedAt: r.CreatedAt})
	}
	return out, total, nil
}
