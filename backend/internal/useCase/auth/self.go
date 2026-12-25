package auth

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
)

// GetSelfProfile returns the signed-in user's lightweight profile.
func (u *AuthUseCase) GetSelfProfile(ctx context.Context, userID uuid.UUID) (*UserInfo, error) {
	user, err := u.users.GetByID(ctx, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get user").Err()
	}
	role, permissions, err := u.SelfAccess(ctx, userID)
	if err != nil {
		return nil, err
	}
	return &UserInfo{
		Permissions:    permissions,
		ID:             user.ID,
		FirstName:      user.FirstName,
		LastName:       user.LastName,
		Picture:        user.Picture,
		Email:          user.Email,
		EmailConfirmed: user.EmailConfirmed,
		Role:           role,
		LastSeen:       user.LastSeen,
		CreatedAt:      user.CreatedAt,
	}, nil
}
