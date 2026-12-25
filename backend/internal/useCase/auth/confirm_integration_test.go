package auth_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// sensitiveActions are the actions that ask the one confirmation. factorsOnly marks those that change the factors: a
// recovery code confirms them too. needsFactor marks those an account without a factor cannot do at all.
var sensitiveActions = []struct {
	name        string
	factorsOnly bool
	needsFactor bool
	call        func(e *factorEnv, ctx context.Context, password string) error
}{
	{name: "delete account", call: func(e *factorEnv, ctx context.Context, p string) error { return e.uc.DeleteAccount(ctx, e.userID, p) }},
	{name: "change email", call: func(e *factorEnv, ctx context.Context, p string) error {
		return e.uc.RequestEmailChange(ctx, e.userID, "new@example.test", p)
	}},
	{name: "set password", call: func(e *factorEnv, ctx context.Context, p string) error {
		return e.uc.SetAccountPassword(ctx, e.userID, p, "Another!2")
	}},
	{name: "link Google", call: func(e *factorEnv, ctx context.Context, p string) error {
		_, _, err := e.uc.StartGoogleLink(ctx, e.userID, p)
		return err
	}},
	{name: "unlink Google", call: func(e *factorEnv, ctx context.Context, p string) error { return e.uc.UnlinkGoogle(ctx, e.userID, p) }},
	{name: "export data", call: func(e *factorEnv, ctx context.Context, _ string) error {
		_, err := e.uc.ExportMyData(ctx, e.userID)
		return err
	}},
	{name: "add passkey", factorsOnly: true, call: func(e *factorEnv, ctx context.Context, p string) error {
		_, err := e.uc.BeginPasskeyRegistration(ctx, e.userID, p)
		return err
	}},
	{name: "remove passkey", factorsOnly: true, call: func(e *factorEnv, ctx context.Context, p string) error {
		return e.uc.RemovePasskey(ctx, e.userID, uuid.Must(uuid.NewV7()), p)
	}},
	{name: "add authenticator", factorsOnly: true, call: func(e *factorEnv, ctx context.Context, p string) error {
		_, err := e.uc.BeginTOTPEnrolment(ctx, e.userID, p)
		return err
	}},
	{name: "remove authenticator", factorsOnly: true, needsFactor: true, call: func(e *factorEnv, ctx context.Context, _ string) error {
		return e.uc.RemoveTOTP(ctx, e.userID)
	}},
	{name: "new recovery codes", factorsOnly: true, needsFactor: true, call: func(e *factorEnv, ctx context.Context, _ string) error {
		_, err := e.uc.RegenerateRecoveryCodes(ctx, e.userID)
		return err
	}},
}

// confirmAccount is one kind of account with its environment; method is what confirms it.
type confirmAccount struct {
	name   string
	env    *factorEnv
	factor bool
	// password is what the account would send in the body.
	password string
	method   secondFactorModel.Method
}

func newConfirmAccounts(t *testing.T) []confirmAccount {
	t.Helper()
	plain := newFactorEnv(t, true)
	passwordless := newFactorEnv(t, false)
	factor := newFactorEnv(t, true)
	factor.enrol(factor.signedIn(0), factorPass)
	return []confirmAccount{
		{name: "password, no factor", env: plain, password: factorPass, method: secondFactorModel.MethodPassword},
		{name: "no password, no factor", env: passwordless, method: secondFactorModel.MethodRecentSignIn},
		{name: "with a factor", env: factor, factor: true, password: factorPass, method: secondFactorModel.MethodTOTP},
	}
}

func (e *factorEnv) recordStepUp(method secondFactorModel.Method, ago time.Duration) {
	e.t.Helper()
	found, err := secondFactorRepo.New(e.db.Queries).SetStepUp(context.Background(), e.session, e.userID,
		secondFactorModel.StepUp{At: time.Now().Add(-ago), Method: method})
	require.NoError(e.t, err)
	require.True(e.t, found)
}

// asked reports that the action stopped at the confirmation.
func asked(err error) bool { return errors.Is(err, secondFactorModel.ErrStepUpRequired.Err()) }

// An action that is not confirmed changes nothing, so one environment serves all the refusals.
func TestEverySensitiveActionAsksForTheConfirmation(t *testing.T) {
	for _, account := range newConfirmAccounts(t) {
		e := account.env
		for _, action := range sensitiveActions {
			if action.needsFactor && !account.factor {
				continue
			}
			if action.name == "change email" && account.password == "" {
				continue // refused before: the account sets a password first
			}
			if action.name == "add authenticator" && account.factor {
				continue // the factor of this account is the authenticator: it is refused as already set up
			}
			t.Run(account.name+"/"+action.name, func(t *testing.T) {
				ctx := e.signedIn(0) // a sign-in alone confirms nothing
				_, err := secondFactorRepo.New(e.db.Queries).SetStepUp(ctx, e.session, e.userID,
					secondFactorModel.StepUp{At: time.Now().Add(-secondFactorModel.StepUpWindow - time.Second), Method: account.method})
				require.NoError(t, err)
				require.True(t, asked(action.call(e, ctx, "")), "an expired step-up")
				if account.factor {
					require.True(t, asked(action.call(e, ctx, account.password)), "the password does not replace the factor")
					e.recordStepUp(secondFactorModel.MethodPassword, time.Minute)
					require.True(t, asked(action.call(e, ctx, "")), "a password step-up does not replace the factor")
					if !action.factorsOnly {
						e.recordStepUp(secondFactorModel.MethodRecoveryCode, time.Minute)
						require.True(t, asked(action.call(e, ctx, "")), "a recovery code manages the factors only")
					}
				}
			})
		}
	}
}

// With a fresh step-up, or with the password of an account without a factor, the action goes on to its own rules.
func TestEverySensitiveActionPassesAfterTheConfirmation(t *testing.T) {
	for _, action := range sensitiveActions {
		for _, account := range newConfirmAccounts(t) {
			if action.needsFactor && !account.factor {
				continue
			}
			e := account.env
			t.Run(account.name+"/"+action.name, func(t *testing.T) {
				methods := []secondFactorModel.Method{account.method}
				if account.factor {
					methods = append(methods, secondFactorModel.MethodPasskey)
					if action.factorsOnly {
						methods = append(methods, secondFactorModel.MethodRecoveryCode)
					}
				}
				if action.name == "delete account" {
					methods = methods[:1] // there is one account to delete
				}
				for _, method := range methods {
					e.recordStepUp(method, time.Minute)
					require.False(t, asked(action.call(e, e.signedIn(time.Hour), "")), string(method))
				}
			})
		}
	}
}

// Older clients of an account without a factor send the password instead of a step-up.
func TestThePasswordStillConfirmsAnAccountWithoutAFactor(t *testing.T) {
	for _, action := range sensitiveActions {
		if action.needsFactor || action.name == "export data" {
			continue
		}
		t.Run(action.name, func(t *testing.T) {
			e := newFactorEnv(t, true)
			wantErr(t, action.call(e, e.signedIn(0), "wrong"), authModel.ErrAuthInvalidOldPassword)
			err := action.call(e, e.signedIn(0), factorPass)
			require.False(t, asked(err))
			require.NotErrorIs(t, err, authModel.ErrAuthInvalidOldPassword.Err())
		})
	}
}

// Guessing through the step-up is the same oracle as through an action: one lockout serves both.
func TestPasswordStepUpGuessesAreLockedWithTheActions(t *testing.T) {
	e := newFactorEnv(t, true)
	stepUp := func(password string) error {
		_, err := e.uc.StepUp(e.signedIn(0), e.userID, auth.StepUpRequest{Method: secondFactorModel.MethodPassword, Password: password})
		return err
	}
	for range 4 {
		wantErr(t, stepUp("wrong"), authModel.ErrAuthInvalidOldPassword)
	}
	wantErr(t, e.uc.UnlinkGoogle(e.signedIn(0), e.userID, "wrong"), authModel.ErrAuthInvalidOldPassword)
	wantErr(t, stepUp(factorPass), authModel.ErrAuthTooManyRequests)
	wantErr(t, e.uc.UnlinkGoogle(e.signedIn(0), e.userID, factorPass), authModel.ErrAuthTooManyRequests)
	require.True(t, e.stepUp().At.IsZero())
}
