package auth

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	notificationPayloads "github.com/cybericebox/platform/backend/internal/model/notification/types/payloads"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// securityPage is where the letters about the protection of an account lead: the sign-in and security part of the profile.
const securityPage = "/profile/?tab=security"

// recoveryKeys are the HMAC keys of the recovery codes, one per key of the platform keyring, the current one first.
func (u *AuthUseCase) recoveryKeys() ([][32]byte, error) {
	if err := u.requireFactorCipher(); err != nil {
		return nil, err
	}
	return u.factorCipher.DeriveKeys(secondFactorModel.RecoveryCodeKeyPurpose), nil
}

// issueRecoveryCodes makes a new set of codes, stores their HMACs (current platform key) in place of the old set and
// returns the codes: the only time they are ever shown.
func (u *AuthUseCase) issueRecoveryCodes(ctx context.Context, f *secondFactorRepo.Repository, userID uuid.UUID) ([]string, error) {
	keys, err := u.recoveryKeys()
	if err != nil {
		return nil, err
	}
	codes, err := secondFactorModel.NewRecoveryCodes()
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to create recovery codes").Err()
	}
	hashes := make([][]byte, 0, len(codes))
	for _, c := range codes {
		hashes = append(hashes, secondFactorModel.HashRecoveryCode(keys[0], userID, c))
	}
	if err = f.ReplaceRecoveryCodes(ctx, userID, hashes, time.Now()); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to store recovery codes").Err()
	}
	return codes, nil
}

// RegenerateRecoveryCodes replaces the recovery codes with a new set. They back up a second factor, so the account needs
// one, and the change needs a fresh step-up made with it (or with a recovery code).
func (u *AuthUseCase) RegenerateRecoveryCodes(ctx context.Context, userID uuid.UUID) ([]string, error) {
	has, err := u.HasSecondFactor(ctx, userID)
	if err != nil {
		return nil, err
	}
	if !has {
		return nil, secondFactorModel.ErrNoSecondFactor.Err()
	}
	if err = u.confirmIdentity(ctx, userID, "", confirmFactors); err != nil {
		return nil, err
	}
	return u.issueRecoveryCodes(ctx, u.factors, userID)
}

// useRecoveryCode spends one unused recovery code of the person.
func (u *AuthUseCase) useRecoveryCode(ctx context.Context, userID uuid.UUID, code string) error {
	keys, err := u.recoveryKeys()
	if err != nil {
		return err
	}
	hashes := make([][]byte, 0, len(keys))
	for _, k := range keys {
		hashes = append(hashes, secondFactorModel.HashRecoveryCode(k, userID, code))
	}
	used, err := u.factors.UseRecoveryCode(ctx, userID, hashes, time.Now())
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to use the recovery code").Err()
	}
	if !used {
		return secondFactorModel.ErrRecoverySignInFailed.WithError(errors.New("second step: unknown or used recovery code")).Err()
	}
	return nil
}

// recoveryCodeUsed writes the journal row and mails the owner. The mail goes whatever the notification preferences say
// (the channel is forced): it is how the owner learns that someone else holds a code. Both are best effort: the sign-in
// already happened.
func (u *AuthUseCase) recoveryCodeUsed(ctx context.Context, userID uuid.UUID, name string) {
	u.journal(ctx, secondFactorModel.ActionRecoveryCodeUsed, userID, "recovery sign-in")
	left, err := u.factors.UnusedRecoveryCodes(ctx, userID)
	if err != nil {
		log.Warn().Err(err).Str("user_id", userID.String()).Msg("Failed to count the recovery codes left")
	}
	if u.notifier == nil {
		return
	}
	if err = u.notifier.Notify(ctx, userID, notificationPayloads.RecoveryCodeUsedPayload{
		Name:        name,
		CodesLeft:   strconv.Itoa(left),
		SecurityURL: u.cfg.Hosts.IDURL(securityPage),
	}, dispatchModel.WithOverrideChannels(notificationTypes.NotificationChannelEmail)); err != nil {
		log.Error().Err(err).Str("user_id", userID.String()).Msg("Failed to notify a recovery code use")
	}
}
