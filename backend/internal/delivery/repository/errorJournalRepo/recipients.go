package errorJournalRepo

import (
	"context"
	"errors"
	"math"
	"strings"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	errorJournalUseCase "github.com/cybericebox/platform/backend/internal/useCase/errorJournal"
	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
)

// RecipientUsers reuses the identity repository's canonical normalized lookup.
// This read model deliberately omits credentials and deleted users.
func (r *Repository) RecipientUsers(ctx context.Context, emails []string) ([]errorJournalUseCase.RecipientUser, error) {
	out := make([]errorJournalUseCase.RecipientUser, 0, len(emails))
	for _, email := range emails {
		u, err := r.q.GetUserByEmail(ctx, strings.ToLower(strings.TrimSpace(email)))
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		roles, err := r.q.ListUserRolesOf(ctx, []uuid.UUID{u.ID})
		if err != nil {
			return nil, err
		}
		recipient := recipientOf(u)
		if len(roles) == 1 {
			recipient.Role = string(userRepo.PrimaryRole(roles[0].Roles))
		}
		if recipient.SeesErrors, err = r.q.UserHoldsRight(ctx, postgres.UserHoldsRightParams{UserID: u.ID, RightKey: string(rights.ErrorsView)}); err != nil {
			return nil, err
		}
		out = append(out, recipient)
	}
	return out, nil
}

// RecipientCandidates is the page of people who may get the alerts, and how many there are in all.
func (r *Repository) RecipientCandidates(ctx context.Context, search string, limit, offset int) ([]errorJournalUseCase.RecipientCandidate, int64, error) {
	params := postgres.CountErrorRecipientCandidatesParams{RightKey: string(rights.ErrorsView), Search: search}
	total, err := r.q.CountErrorRecipientCandidates(ctx, params)
	if err != nil {
		return nil, 0, err
	}
	// Such a page is past the end of any list, and it does not fit the query.
	if limit < 0 || limit > math.MaxInt32 || offset < 0 || offset > math.MaxInt32 {
		return []errorJournalUseCase.RecipientCandidate{}, total, nil
	}
	rows, err := r.q.ListErrorRecipientCandidates(ctx, postgres.ListErrorRecipientCandidatesParams{
		RightKey: params.RightKey, Search: search, LimitVal: int32(limit), OffsetVal: int32(offset),
	})
	if err != nil {
		return nil, 0, err
	}
	out := make([]errorJournalUseCase.RecipientCandidate, 0, len(rows))
	for _, u := range rows {
		out = append(out, errorJournalUseCase.RecipientCandidate{UserID: u.ID, FirstName: u.FirstName, LastName: u.LastName, Email: u.Email})
	}
	return out, total, nil
}

func recipientOf(u postgres.User) errorJournalUseCase.RecipientUser {
	return errorJournalUseCase.RecipientUser{Email: u.Email, UserID: u.ID, FirstName: u.FirstName, LastName: u.LastName, Status: u.Status, EmailConfirmed: u.EmailConfirmed}
}
