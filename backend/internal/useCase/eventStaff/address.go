package eventStaff

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// addressOf is the address a request names a person by: what was typed, or the address of the chosen account. Both go
// on by the same rules. It is read only after the caller's right is checked.
func addressOf(ctx context.Context, repo Repository, email string, userID uuid.UUID) (string, error) {
	if userID.IsNil() {
		return cleanEmail(email)
	}
	user, err := repo.GetUserByID(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", userModel.ErrUserNotFound.Err()
	}
	if err != nil {
		return "", platformErr(err, "Failed to read the chosen account")
	}
	return cleanEmail(user.Email)
}
