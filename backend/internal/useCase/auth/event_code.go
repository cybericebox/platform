package auth

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventSignInRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/limits"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
)

// SetEntryCodeKeys gives the sign-in by event code its HMAC keys.
func (u *AuthUseCase) SetEntryCodeKeys(keys authModel.EntryCodeKeys) { u.entryKeys = keys }

// EventCodeSignIn is one try of an entry code.
type EventCodeSignIn struct {
	EventID uuid.UUID
	// Code is what the person typed.
	Code string
	// Browser names the browser (its own random cookie) and Address is the client's address; both only count tries.
	Browser, Address string
	Meta             authModel.SessionMetadata
	// Hidden: the event lets no visitor in (or there is none), so "codes are off" is answered as a wrong code.
	Hidden bool
}

// EventCodeSignInEnabled reports whether the event takes entry codes.
func (u *AuthUseCase) EventCodeSignInEnabled(ctx context.Context, eventID uuid.UUID) (bool, error) {
	enabled, err := u.entryCodes.Enabled(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, nil
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sign-in by code").Err()
	}
	return enabled, nil
}

// SignInWithEventCode spends an entry code and returns the cookie of a session limited to the event. Only wrong tries
// are counted: a minute holds so many per browser, per address (a hall shares one) and per event, across instances.
func (u *AuthUseCase) SignInWithEventCode(ctx context.Context, in EventCodeSignIn) (cookie string, err error) {
	enabled, err := u.EventCodeSignInEnabled(ctx, in.EventID)
	if err != nil {
		return "", err
	}
	if !enabled {
		if !in.Hidden {
			return "", authModel.ErrAuthEventSessionDisabled.Err()
		}
		in.Code = "" // no code can match; the try is counted as a wrong one
	}
	if len(u.entryKeys) == 0 {
		return "", model.ErrPlatform.WithMessage("Sign-in by code has no key").Err()
	}
	setAttemptUser, attemptDone := u.trackSignIn(attemptMethodEventCode, in.Meta)
	defer func() { attemptDone(err) }()

	userID, err := u.spendEventCode(ctx, in)
	if err != nil {
		return "", err
	}
	setAttemptUser(userID)
	cookie, err = u.CreateEventSession(ctx, userID, in.EventID, in.Meta)
	if err != nil {
		// Whatever keeps the person out answers as a wrong code does.
		var refused *eventSessionRefused
		if errors.As(err, &refused) {
			return "", authModel.ErrAuthEntryCodeInvalid.WithError(refused.reason).Err()
		}
		return "", err
	}
	return cookie, nil
}

// spendEventCode checks the limits and takes the code, as one step for the event: the count and the wrong try it adds
// can not race another instance.
func (u *AuthUseCase) spendEventCode(ctx context.Context, in EventCodeSignIn) (uuid.UUID, error) {
	var userID uuid.UUID
	var refusal error
	err := u.inCodeTry(ctx, func(txCtx context.Context, codes *eventSignInRepo.Repository) error {
		if err := codes.Lock(txCtx, in.EventID); err != nil {
			return err
		}
		now := time.Now()
		browser, address := u.entryKeys.Mark("browser", in.Browser), u.entryKeys.Mark("address", in.Address)
		failures, err := codes.CountFailures(txCtx, in.EventID, browser, address, now.Add(-authModel.EntryCodeWindow))
		if err != nil {
			return err
		}
		limit := limits.Get()
		if failures.Browser >= int64(limit.EventCodePerBrowser) || failures.Address >= int64(limit.EventCodePerAddress) ||
			failures.Event >= int64(limit.EventCodePerEvent) {
			refusal = tooManyRequests(authModel.EntryCodeWindow)
			return nil
		}
		if code, ok := authModel.NormalizeEntryCode(in.Code); ok {
			userID, err = codes.Consume(txCtx, in.EventID, u.entryKeys.Hashes(in.EventID, code), now)
			if err == nil {
				return nil
			}
			if !repositoryTools.IsObjectNotFoundError(err) {
				return err
			}
		}
		refusal = authModel.ErrAuthEntryCodeInvalid.Err()
		return codes.AddFailure(txCtx, in.EventID, browser, address, now)
	})
	if err != nil {
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check the entry code").Err()
	}
	if refusal != nil {
		return uuid.Nil, refusal
	}
	return userID, nil
}

// inCodeTry runs fn in a transaction; without a unit of work (isolated tests) it runs as it is.
func (u *AuthUseCase) inCodeTry(ctx context.Context, fn func(context.Context, *eventSignInRepo.Repository) error) error {
	if u.factorUnit == nil {
		return fn(ctx, u.entryCodes)
	}
	txCtx, repo, unit, err := u.factorUnit.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = fn(txCtx, eventSignInRepo.New(repo)); err != nil {
		return err
	}
	return unit.Save()
}
