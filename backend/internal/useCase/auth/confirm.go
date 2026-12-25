package auth

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// confirmation says what the step-up of an account with a second factor has to be made with.
type confirmation int

const (
	// confirmAccount: a sensitive action of the account (deletion, email, password, Google, data export): a passkey
	// or a code of the authenticator app.
	confirmAccount confirmation = iota
	// confirmFactors: a change of the factors: also a recovery code, which stands in for a lost factor.
	confirmFactors
)

func (c confirmation) accepts(m secondFactorModel.Method) bool {
	if c == confirmFactors {
		return m.ConfirmsFactorChange()
	}
	return m.IsSecondFactor()
}

// confirmIdentity is the one check that whoever acts is still the owner of the account; every sensitive action asks it.
// It passes with a step-up (POST /auth/step-up, or the second step of the sign-in) made on this session in the last
// StepUpWindow; an account with a second factor needs one made with it. An account without one may send its password
// instead (older clients do), under the lockout of the password checks. Otherwise the answer is ErrStepUpRequired and
// the client confirms and repeats the request.
func (u *AuthUseCase) confirmIdentity(ctx context.Context, userID uuid.UUID, password string, kind confirmation) error {
	has, err := u.HasSecondFactor(ctx, userID)
	if err != nil {
		return err
	}
	if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok && claims.SessionID != uuid.Nil {
		s, sErr := u.stepUpOf(ctx, claims.SessionID)
		if sErr != nil {
			return sErr
		}
		if s.Fresh(time.Now(), secondFactorModel.StepUpWindow) && (!has || kind.accepts(s.Method)) {
			return nil
		}
	}
	if !has && password != "" {
		user, gErr := u.users.GetByID(ctx, userID)
		if gErr != nil {
			return model.ErrPlatform.WithError(gErr).WithMessage("Failed to get user").Err()
		}
		if user.HasPassword() {
			return u.checkCurrentPassword(userID, password, user.HashedPassword)
		}
	}
	return secondFactorModel.ErrStepUpRequired.Err()
}

// RequireConfirmation is confirmIdentity of an account action for delivery that has to ask before it spends something
// that cannot be used twice (a bot-check token).
func (u *AuthUseCase) RequireConfirmation(ctx context.Context, userID uuid.UUID) error {
	return u.confirmIdentity(ctx, userID, "", confirmAccount)
}
