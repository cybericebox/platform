package userModel

import (
	"strings"
	"time"

	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
)

// An account whose set-up is not finished may enter an event with an entry code. Before anything of the event opens it
// gives its name, when it has none, and accepts the documents, stored as the set-up stores them. The account stays
// incomplete: no password, the address not proven, and the set-up link keeps working.

// EventStepRequired reports whether that step is still ahead. required are the documents the installation has.
func (u *User) EventStepRequired(required []string) bool {
	return u.IsIncomplete() && (u.MissingName() || !CoversDocuments(u.LegalDocuments, required))
}

// MissingName reports whether the first or the last name is empty.
func (u *User) MissingName() bool {
	return strings.TrimSpace(u.FirstName) == "" || strings.TrimSpace(u.LastName) == ""
}

// CompleteEventStep takes the step: firstName and lastName fill only what is empty; accepted are the documents the page
// showed, which with those accepted before must cover required.
func (u *User) CompleteEventStep(firstName, lastName string, accepted, required []string, now time.Time) error {
	if !u.IsIncomplete() {
		return authModel.ErrSetupAlreadyComplete.Err()
	}
	if strings.TrimSpace(u.FirstName) != "" {
		firstName = u.FirstName
	}
	if strings.TrimSpace(u.LastName) != "" {
		lastName = u.LastName
	}
	if err := ValidName(firstName, lastName); err != nil {
		return err
	}
	if strings.TrimSpace(firstName) == "" || strings.TrimSpace(lastName) == "" {
		return ErrUserNameRequired.Err()
	}
	covered := CoversDocuments(u.LegalDocuments, required)
	if !covered && !CoversDocuments(accepted, required) {
		return authModel.ErrTosNotAccepted.WithPublicContext("required_documents", CanonicalDocuments(required)).Err()
	}
	u.FirstName, u.LastName = firstName, lastName
	if !covered {
		u.TosAcceptedAt = new(now)
		u.LegalDocuments = CanonicalDocuments(accepted)
	}
	u.touch(now)
	return nil
}
