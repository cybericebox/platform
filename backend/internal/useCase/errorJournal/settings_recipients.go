package errorJournalUseCase

import (
	"context"
	"strings"

	errorJournal "github.com/cybericebox/platform/backend/internal/model/errorJournal"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"
)

// RecipientUser is notification-settings metadata, not an authentication claim.
// Invited accounts may have EmailConfirmed already, so activation is also required.
type RecipientUser struct {
	Email          string
	UserID         uuid.UUID
	FirstName      string
	LastName       string
	Role           string
	Status         string
	EmailConfirmed bool
	Eligible       bool
	// SeesErrors: the person holds errors.view (or full access); only such a person gets the alerts.
	SeesErrors bool
}

// RecipientCandidate is a person who may be added: a name and an address, nothing more.
type RecipientCandidate struct {
	UserID    uuid.UUID
	FirstName string
	LastName  string
	Email     string
}

// Page sizes of the candidate search.
const (
	defaultCandidates = 10
	maxCandidates     = 50
)

// ListErrorRecipientCandidates searches the people who may be added: active, confirmed, with the right to see errors.
func (j *Journal) ListErrorRecipientCandidates(ctx context.Context, search string, page, pageSize int) ([]RecipientCandidate, int64, error) {
	if pageSize <= 0 {
		pageSize = defaultCandidates
	}
	pageSize = min(pageSize, maxCandidates)
	page = max(page, 1)
	return j.repo.RecipientCandidates(ctx, strings.TrimSpace(search), pageSize, (page-1)*pageSize)
}

func recipientEligible(u RecipientUser) bool {
	return u.SeesErrors && u.Status == "active" && u.EmailConfirmed
}

func (j *Journal) recipientMetadata(ctx context.Context, emails []string) ([]RecipientUser, error) {
	users, err := j.repo.RecipientUsers(ctx, emails)
	if err != nil {
		return nil, err
	}
	byEmail := map[string]RecipientUser{}
	for _, u := range users {
		u.Email = strings.ToLower(u.Email)
		u.Eligible = recipientEligible(u)
		byEmail[u.Email] = u
	}
	out := make([]RecipientUser, 0, len(emails))
	for _, email := range emails {
		email = strings.ToLower(strings.TrimSpace(email))
		u, ok := byEmail[email]
		if !ok {
			u = RecipientUser{Email: email, Status: "unavailable"}
		}
		out = append(out, u)
	}
	return out, nil
}

// validateRecipientUsers checks the list to be saved. The right is asked of an added address only: somebody on the
// list who lost it must not block saving the rest; they are shown without the right and get nothing.
func (j *Journal) validateRecipientUsers(ctx context.Context, emails, stored []string) error {
	users, err := j.recipientMetadata(ctx, emails)
	if err != nil {
		return err
	}
	kept := map[string]bool{}
	for _, email := range stored {
		kept[strings.ToLower(email)] = true
	}
	for _, u := range users {
		if u.Status != "active" && u.Status != "incomplete" {
			return errorJournal.ErrRecipientUnavailable.Err()
		}
		if !u.SeesErrors && !kept[u.Email] {
			return errorJournal.ErrRecipientNoRight.Err()
		}
	}
	return nil
}

func (j *Journal) recipientsEligible(ctx context.Context, s errorJournal.Settings) ([]string, error) {
	emails := append([]string{}, s.Emails...)
	if s.EmailToSuperAdmins {
		admins, err := j.repo.ErrorManagerEmails(ctx)
		if err != nil {
			return nil, err
		}
		emails = append(emails, admins...)
	}
	users, err := j.recipientMetadata(ctx, emails)
	if err != nil {
		return nil, err
	}
	skipped := 0
	for _, u := range users {
		if !u.Eligible {
			skipped++
		}
	}
	if skipped > 0 {
		// Counts only: no address goes into the log.
		log.Warn().Int("skipped", skipped).Msg("Error alerts are not sent to recipients who are blocked, not yet confirmed or without the right to view errors")
	}
	seen := map[string]bool{}
	out := []string{}
	for _, u := range users {
		if u.Eligible && !seen[u.Email] {
			seen[u.Email] = true
			out = append(out, u.Email)
		}
	}
	return out, nil
}

// Recheck at execution time: removing/blocking a recipient cancels queued alerts.
func (j *Journal) deliveryEmailEligible(ctx context.Context, email string) (bool, error) {
	settings, err := j.repo.GetSettings(ctx)
	if err != nil {
		return false, err
	}
	recipients, err := j.recipientsEligible(ctx, settings)
	if err != nil {
		return false, err
	}
	for _, to := range recipients {
		if strings.EqualFold(to, email) {
			return true, nil
		}
	}
	return false, nil
}
