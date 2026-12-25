package auth

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// The bounds of the text people are searched by, in characters.
const (
	minLookupText = 2
	maxLookupText = 100
)

// PersonHint is a person offered to whoever adds somebody: EmailHint is the address partly hidden, or in full for who
// may see addresses and for who typed it.
type PersonHint struct {
	ID                                      uuid.UUID
	FirstName, LastName, Picture, EmailHint string
}

// LookupPeople finds the active people of the platform by a part of their name or by their exact address. The route
// admits whoever holds a right that names a person somewhere (routerights).
func (u *AuthUseCase) LookupPeople(ctx context.Context, text string) ([]PersonHint, error) {
	text = strings.TrimSpace(text)
	if n := utf8.RuneCountInString(text); n < minLookupText || n > maxLookupText {
		return nil, appErr.ErrInvalidData.WithMessage("The search text must be 2 to 100 characters").Err()
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	checker, found := rights.From(ctx)
	if !ok || !found {
		return nil, appErr.ErrForbidden.Err()
	}
	personal, err := checker.Check(ctx, claims.UserID, rights.UsersPersonal, rights.All())
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check the right to see addresses").Err()
	}
	people, err := u.users.Lookup(ctx, text)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to search people").Err()
	}
	out := make([]PersonHint, len(people))
	for i, p := range people {
		hint := p.Email
		if !personal && !strings.EqualFold(p.Email, text) {
			hint = emailHint(p.Email)
		}
		out[i] = PersonHint{ID: p.ID, FirstName: p.FirstName, LastName: p.LastName, Picture: p.Picture, EmailHint: hint}
	}
	return out, nil
}

// emailHint keeps the first two letters of the local part and the domain ("ol…@gmail.com"); a local part of one or
// two letters is hidden whole.
func emailHint(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 0 {
		return "…"
	}
	local := []rune(email[:at])
	if len(local) <= 2 {
		return "…" + email[at:]
	}
	return string(local[:2]) + "…" + email[at:]
}
