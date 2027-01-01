package auth_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// brokenMail is a server whose mail does not work.
type brokenMail struct{}

func (brokenMail) Notify(context.Context, uuid.UUID, notificationTypes.NotificationPayload, ...dispatchModel.NotifyOption) error {
	return errors.New("no mail provider")
}

// newLinkedAdminEnv is the first administrator right after the set-up by the link of the server command: the person, the
// address and the session of the environment are theirs. It also returns the spent link.
func newLinkedAdminEnv(t *testing.T) (*factorEnv, string) {
	t.Helper()
	ctx := context.Background()
	e := newFactorEnv(t, true)
	link, err := e.uc.IssueFirstAdminLink(ctx, "root@example.test")
	require.NoError(t, err)
	_, raw, found := strings.Cut(link.URL, "token=")
	require.True(t, found)
	cookie, _, err := e.uc.CompleteRegistration(ctx, raw, "Root", "Admin", factorPass, nil, "", authModel.SessionMetadata{})
	require.NoError(t, err)
	require.NotEmpty(t, cookie)
	e.email = "root@example.test"
	require.NoError(t, e.db.Pool.QueryRow(ctx, `SELECT u.id, s.id FROM users u JOIN sessions s ON s.user_id = u.id WHERE u.email = $1`, e.email).
		Scan(&e.userID, &e.session))
	return e, raw
}

func (e *factorEnv) hasFactor() bool {
	e.t.Helper()
	has, err := e.uc.HasSecondFactor(context.Background(), e.userID)
	require.NoError(e.t, err)
	return has
}

// requireLetter proves that the first factor added on the session of ctx waits for the letter and wakes nothing.
func (e *factorEnv) requireLetter(ctx context.Context) {
	e.t.Helper()
	_, codes, pending, err := e.startTOTP(ctx)
	require.NoError(e.t, err)
	require.NotNil(e.t, pending, "the letter is needed")
	require.Empty(e.t, codes)
	require.False(e.t, e.hasFactor())
}

func (e *factorEnv) reasonOf(action secondFactorModel.JournalAction) (reason string) {
	e.t.Helper()
	require.NoError(e.t, e.db.Pool.QueryRow(context.Background(), `SELECT reason FROM factor_journal WHERE user_id = $1 AND action = $2`, e.userID, string(action)).Scan(&reason))
	return reason
}

// The code of the application is the proof: the factor counts at once, also on a server without working mail, and the
// journal says what confirmed it.
func TestTheFirstAdministratorConfirmsTheFirstAuthenticatorWithoutALetter(t *testing.T) {
	for name, notifier := range map[string]func(*factorEnv) auth.INotifier{
		"mail works":  func(e *factorEnv) auth.INotifier { return e.mail },
		"mail fails":  func(*factorEnv) auth.INotifier { return brokenMail{} },
		"mail absent": func(*factorEnv) auth.INotifier { return nil },
	} {
		t.Run(name, func(t *testing.T) {
			e, _ := newLinkedAdminEnv(t)
			e.uc = e.newUCWith(notifier(e))
			_, codes, pending, err := e.startTOTP(e.ctx())
			require.NoError(t, err)
			require.Nil(t, pending)
			require.Len(t, codes, secondFactorModel.RecoveryCodeCount)
			require.True(t, e.hasFactor())
			require.NotContains(t, e.mail.types(), notificationTypes.NotificationTypeSecondFactorConfirmation)
			require.Equal(t, secondFactorModel.ReasonFirstAdminTOTP, e.reasonOf(secondFactorModel.ActionTOTPEnrolled))
			require.Empty(t, e.journal.actions(), "journaled once, with the change")
			require.Zero(t, e.count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND first_factor_until IS NOT NULL`), "the permission is spent")
		})
	}
}

func TestTheFirstAdministratorConfirmsTheFirstPasskeyWithoutALetter(t *testing.T) {
	e, _ := newLinkedAdminEnv(t)
	a := newSoftAuthenticator(t, passkeyOrigin, passkeyRPID)
	a.userHandle = e.userID.Bytes()
	reg, err := e.uc.BeginPasskeyRegistration(e.ctx(), e.userID, factorPass)
	require.NoError(t, err)
	key, codes, pending, err := e.uc.FinishPasskeyRegistration(e.ctx(), e.userID, reg.CeremonyID, "Laptop", a.create(reg.Options))
	require.NoError(t, err)
	require.Nil(t, pending)
	require.Len(t, codes, secondFactorModel.RecoveryCodeCount)
	require.True(t, e.hasFactor())
	require.Equal(t, key.ID.String()+"; "+secondFactorModel.ReasonFirstAdminPasskey, e.reasonOf(secondFactorModel.ActionPasskeyAdded))
	require.Empty(t, e.journal.actions())
}

// No trace, no factor: the permission stays and the next try works.
func TestTheFirstFactorWithoutALetterNeedsItsJournalRow(t *testing.T) {
	e, _ := newLinkedAdminEnv(t)
	ctx := context.Background()
	_, err := e.db.Pool.Exec(ctx, `ALTER TABLE factor_journal ADD CONSTRAINT factor_journal_closed CHECK (false) NOT VALID`)
	require.NoError(t, err)
	_, _, _, err = e.startTOTP(e.ctx())
	require.Error(t, err)
	require.False(t, e.hasFactor())
	_, err = e.db.Pool.Exec(ctx, `ALTER TABLE factor_journal DROP CONSTRAINT factor_journal_closed`)
	require.NoError(t, err)
	_, _, pending, err := e.startTOTP(e.ctx())
	require.NoError(t, err)
	require.Nil(t, pending)
}

// Whoever learned the password signs in to a session of their own: the letter.
func TestAnotherSessionOfTheFirstAdministratorNeedsTheLetter(t *testing.T) {
	e, _ := newLinkedAdminEnv(t)
	cookie, _, err := e.uc.SignIn(context.Background(), e.email, factorPass, "", authModel.SessionMetadata{})
	require.NoError(t, err)
	require.NotEmpty(t, cookie)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND first_factor_until IS NOT NULL`), "a sign-in gives no permission")
	e.requireLetter(e.otherSession())

	// the set-up session still has its own, and what the other one held is over
	mailed := e.mailedToken()
	_, _, pending, err := e.startTOTP(e.ctx())
	require.NoError(t, err)
	require.Nil(t, pending)
	require.Zero(t, e.count(`SELECT count(*) FROM second_factor_pending WHERE user_id = $1`))
	_, err = e.uc.ConfirmSecondFactor(e.ctx(), e.userID, mailed)
	wantErr(t, err, secondFactorModel.ErrSecondFactorConfirmInvalid)
}

// A copy of the spent link opens no session, and so confirms nothing.
func TestAStolenOldLinkOfTheFirstAdministratorConfirmsNothing(t *testing.T) {
	e, raw := newLinkedAdminEnv(t)
	cookie, _, err := e.uc.CompleteRegistration(context.Background(), raw, "Eve", "Thief", "Another!1", nil, "", authModel.SessionMetadata{})
	require.ErrorIs(t, err, authModel.ErrInvalidToken.Err())
	require.Empty(t, cookie)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`))
	e.requireLetter(e.otherSession())
}

func TestTheFirstAdministratorNeedsTheLetterAfterTheShortTime(t *testing.T) {
	e, _ := newLinkedAdminEnv(t)
	var until time.Time
	require.NoError(t, e.db.Pool.QueryRow(context.Background(), `SELECT first_factor_until FROM sessions WHERE id = $1`, e.session).Scan(&until))
	require.WithinDuration(t, time.Now().Add(secondFactorModel.FirstAdminFactorTTL), until, time.Minute)
	e.exec(`UPDATE sessions SET first_factor_until = now() - interval '1 second' WHERE user_id = $1`)
	e.requireLetter(e.ctx())
}

// Once a factor was confirmed, the next first one (all were removed) needs the letter, in the same session and time.
func TestALaterFactorOfTheFirstAdministratorNeedsTheLetter(t *testing.T) {
	e, _ := newLinkedAdminEnv(t)
	enrolment, _, pending, err := e.startTOTP(e.ctx())
	require.NoError(t, err)
	require.Nil(t, pending)
	require.NoError(t, e.totpStepUp(enrolment, 1))
	require.NoError(t, e.uc.RemoveTOTP(e.ctx(), e.userID))
	e.requireLetter(e.ctx())

	// also when the permission were still there: the journal remembers the earlier factor
	e.exec(`DELETE FROM second_factor_pending WHERE user_id = $1`)
	e.exec(`UPDATE sessions SET first_factor_until = now() + interval '10 minutes' WHERE user_id = $1`)
	e.requireLetter(e.ctx())
}

// The reset by the operator ends the sessions, and the permission with them.
func TestAfterTheOperatorsResetTheLetterIsNeeded(t *testing.T) {
	for name, enrolled := range map[string]bool{"with a factor": true, "before any factor": false} {
		t.Run(name, func(t *testing.T) {
			e, _ := newLinkedAdminEnv(t)
			if enrolled {
				_, _, _, err := e.startTOTP(e.ctx())
				require.NoError(t, err)
			}
			require.NoError(t, e.breakGlassUC().ResetSuperAdminSecondFactor(context.Background(), e.email))
			require.Zero(t, e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`))
			e.requireLetter(e.ctx()) // a cookie of the ended session
			e.exec(`DELETE FROM second_factor_pending WHERE user_id = $1`)
			e.requireLetter(e.otherSession())
		})
	}
}

// Full access given by another administrator, or a set-up by a mailed link, gives no permission.
func TestAPersonGivenRightsByOthersNeedsTheLetter(t *testing.T) {
	e := newFactorEnv(t, true)
	e.makeSuperAdmin()
	e.requireLetter(e.ctx())
	require.Zero(t, e.count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND first_factor_until IS NOT NULL`))

	admin, _ := newLinkedAdminEnv(t)
	repo := secondFactorRepo.New(admin.db.Queries)
	stranger := uuid.Must(uuid.NewV7())
	taken, err := repo.TakeFirstFactor(context.Background(), stranger, admin.session, time.Now())
	require.NoError(t, err)
	require.False(t, taken, "the session of the first administrator works for nobody else")
}

// An ordinary registration marks no session; the person given rights right after it confirms by the letter.
func TestAnOrdinaryRegistrationGivesNoPermission(t *testing.T) {
	e := newFirstAdminEnv(t)
	require.NoError(t, e.uc.BeginEmailRegistration(context.Background(), "ann@example.test", ""))
	require.NoError(t, e.finish(e.mail.registrationURL(t)))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sessions`))
	require.Zero(t, e.count(`SELECT count(*) FROM sessions WHERE first_factor_until IS NOT NULL`))

	// an account that needs no letter is as before, without a word about the first administrator
	plain := newFactorEnv(t, true)
	_, _, pending, err := plain.startTOTP(rbac.ContextWithCurrentUserSession(context.Background(), plain.claims(rbac.RoleUser)))
	require.NoError(t, err)
	require.Nil(t, pending)
	require.Equal(t, []secondFactorModel.JournalAction{secondFactorModel.ActionTOTPEnrolled}, plain.journal.actions())
	require.Empty(t, plain.journal.events[0].Reason)
}
