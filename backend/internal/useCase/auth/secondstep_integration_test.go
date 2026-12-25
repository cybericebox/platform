package auth_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
)

func (e *factorEnv) sessions() int {
	return e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`)
}

// Whether an account exists or has a factor is never told before the password is right.
func TestTheSecondStepIsNotShownToAWrongPassword(t *testing.T) {
	ctx := context.Background()
	meta := authModel.SessionMetadata{}

	e := newFactorEnv(t, true)
	e.enrol(e.ctx(), factorPass)
	for _, c := range [][2]string{{e.email, "wrong"}, {"nobody@example.test", factorPass}} {
		cookie, _, err := e.uc.SignIn(ctx, c[0], c[1], "", meta)
		require.Empty(t, cookie)
		wantErr(t, err, authModel.ErrAuthInvalidUserCredentials)
		var next *auth.SecondStepRequired
		require.NotErrorAs(t, err, &next)
	}

	passwordless := newFactorEnv(t, false)
	_, stepErr := passwordless.uc.StepUp(passwordless.signedIn(time.Minute), passwordless.userID, auth.StepUpRequest{Method: secondFactorModel.MethodPassword})
	require.NoError(t, stepErr)
	passwordless.enrol(passwordless.signedIn(time.Minute), "")
	_, _, err := passwordless.uc.SignIn(ctx, passwordless.email, factorPass, "", meta)
	wantErr(t, err, authModel.ErrAuthInvalidUserCredentials)
	var next *auth.SecondStepRequired
	require.NotErrorAs(t, err, &next)
}

func TestAnAccountWithAFactorGetsOneSessionOnlyAfterTheSecondStep(t *testing.T) {
	ctx := context.Background()
	meta := authModel.SessionMetadata{IP: "203.0.113.7"}
	e := newFactorEnv(t, true)
	enrolment, _ := e.enrol(e.ctx(), factorPass)
	before := e.sessions()

	mark := e.firstStep()
	require.Equal(t, before, e.sessions(), "the password alone opens nothing")
	require.Zero(t, e.count(`SELECT count(*) FROM sign_in_attempts WHERE user_id = $1`))
	methods, err := e.uc.SecondStepState(ctx, mark)
	require.NoError(t, err)
	require.Equal(t, auth.SecondStepMethods{TOTP: true}, methods)

	cookie, _, err := e.uc.SecondStepTOTP(ctx, mark, code(t, enrolment, 1), meta)
	require.NoError(t, err)
	require.Equal(t, before+1, e.sessions())
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sign_in_attempts WHERE user_id = $1 AND method = 'password' AND outcome = 'success'`))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sign_in_attempts WHERE user_id = $1`), "one sign-in, one row")

	pass, err := e.uc.OpenSession(cookie)
	require.NoError(t, err)
	state, err := e.uc.StepUpState(ctx, pass.Ticket.SessionID)
	require.NoError(t, err)
	require.Equal(t, secondFactorModel.MethodTOTP, state.Method)
	require.True(t, state.Fresh(time.Now(), secondFactorModel.StepUpWindow))

	// The mark is spent, and the code works once: neither at the next sign-in nor for a step-up.
	_, _, err = e.uc.SecondStepTOTP(ctx, mark, code(t, enrolment, 1), meta)
	wantErr(t, err, authModel.ErrAuthSecondStepExpired)
	_, _, err = e.uc.SecondStepTOTP(ctx, e.firstStep(), code(t, enrolment, 1), meta)
	wantErr(t, err, secondFactorModel.ErrTOTPCodeUsed)
	wantErr(t, e.totpStepUp(enrolment, 1), secondFactorModel.ErrTOTPCodeUsed)
}

func TestACodeUsedForAStepUpDoesNotSignIn(t *testing.T) {
	e := newFactorEnv(t, true)
	enrolment, _ := e.enrol(e.ctx(), factorPass)
	require.NoError(t, e.totpStepUp(enrolment, 1))
	_, _, err := e.uc.SecondStepTOTP(context.Background(), e.firstStep(), code(t, enrolment, 1), authModel.SessionMetadata{})
	wantErr(t, err, secondFactorModel.ErrTOTPCodeUsed)
}

func TestAPasskeyFinishesTheSecondStep(t *testing.T) {
	ctx := context.Background()
	e := newFactorEnv(t, true)
	a, _ := e.addPasskey(e.signedIn(0))
	mark := e.firstStep()
	methods, err := e.uc.SecondStepState(ctx, mark)
	require.NoError(t, err)
	require.Equal(t, auth.SecondStepMethods{Passkey: true}, methods)

	ceremony, err := e.uc.BeginSecondStepPasskey(ctx, mark)
	require.NoError(t, err)
	assertion := a.get(ceremony.Options)
	// A challenge answers the sign-in it was made for and no other.
	_, _, err = e.uc.SecondStepPasskey(ctx, e.firstStep(), ceremony.CeremonyID, assertion, authModel.SessionMetadata{})
	wantErr(t, err, secondFactorModel.ErrStepUpFailed)

	ceremony, err = e.uc.BeginSecondStepPasskey(ctx, mark)
	require.NoError(t, err)
	cookie, _, err := e.uc.SecondStepPasskey(ctx, mark, ceremony.CeremonyID, a.get(ceremony.Options), authModel.SessionMetadata{})
	require.NoError(t, err)
	require.NotEmpty(t, cookie)
}

func TestWrongAnswersEndTheSecondStep(t *testing.T) {
	ctx := context.Background()
	meta := authModel.SessionMetadata{}
	e := newFactorEnv(t, true)
	_, codes := e.enrol(e.ctx(), factorPass)
	before := e.sessions()

	mark := e.firstStep()
	for range 5 {
		_, _, err := e.uc.SecondStepRecovery(ctx, mark, "AAAA-AAAA-AAAA", meta)
		require.Error(t, err)
	}
	cookie, _, err := e.uc.SecondStepRecovery(ctx, mark, codes[0], meta)
	require.Error(t, err, "the answers of the mark, or of the account, are spent")
	require.Empty(t, cookie)
	require.Equal(t, before, e.sessions())
	require.Equal(t, secondFactorModel.RecoveryCodeCount,
		e.count(`SELECT count(*) FROM user_recovery_codes WHERE user_id = $1 AND used_at IS NULL`))
}

func TestAPasswordChangeEndsTheSecondStep(t *testing.T) {
	e := newFactorEnv(t, true)
	enrolment, _ := e.enrol(e.ctx(), factorPass)
	mark := e.firstStep()
	// The change needs the factor; the step-up is recorded directly, so the next code stays unused.
	_, err := secondFactorRepo.New(e.db.Queries).SetStepUp(context.Background(), e.session, e.userID, secondFactorModel.StepUp{At: time.Now(), Method: secondFactorModel.MethodTOTP})
	require.NoError(t, err)
	require.NoError(t, e.uc.SetAccountPassword(e.ctx(), e.userID, "", "Another!2"))
	_, _, err = e.uc.SecondStepTOTP(context.Background(), mark, code(t, enrolment, 1), authModel.SessionMetadata{})
	wantErr(t, err, authModel.ErrAuthSecondStepExpired)
}

func TestAnAccountBlockedAfterThePasswordDoesNotFinish(t *testing.T) {
	e := newFactorEnv(t, true)
	enrolment, _ := e.enrol(e.ctx(), factorPass)
	before := e.sessions()
	mark := e.firstStep()
	_, err := e.db.Pool.Exec(context.Background(), `UPDATE users SET status = 'blocked' WHERE id = $1`, e.userID)
	require.NoError(t, err)
	_, _, err = e.uc.SecondStepTOTP(context.Background(), mark, code(t, enrolment, 1), authModel.SessionMetadata{})
	wantErr(t, err, authModel.ErrAuthAccountBlocked)
	require.Equal(t, before, e.sessions())
}
