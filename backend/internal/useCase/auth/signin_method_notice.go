package auth

import (
	"context"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	notificationPayloads "github.com/cybericebox/platform/backend/internal/model/notification/types/payloads"
)

// noticeGoogleAdded mails the owner that sign-in with Google was added to the account. The link is made whether or
// not the letter leaves.
func (u *AuthUseCase) noticeGoogleAdded(ctx context.Context, userID uuid.UUID, name, googleEmail string) {
	if u.notifier == nil {
		return
	}
	if err := u.notifier.Notify(ctx, userID, notificationPayloads.SignInMethodAddedPayload{
		Name: name, GoogleEmail: googleEmail, SecurityURL: u.cfg.Hosts.IDURL(securityPage),
	}); err != nil {
		log.Error().Err(err).Str("user_id", userID.String()).Msg("Failed to notify a new way to sign in")
	}
}
