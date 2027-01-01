package auth

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	temporalCodeModel "github.com/cybericebox/platform/backend/internal/model/temporalCode"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// Whoever has a second factor is asked for it at every sign-in that did not prove one: the first step (password,
// Google) creates no session, only a short-lived mark in the browser that opens the second step and nothing else. A
// passkey sign-in with user verification is both steps at once; a sign-in by entry code opens one event only.
const (
	// SecondStepTTL is how long the second step waits for its answer.
	SecondStepTTL = 5 * time.Minute
	// secondStepAttempts is how many answers one mark takes; the account lockout of the sign-in counts them too.
	secondStepAttempts = 5
)

// First steps of a sign-in.
const (
	firstStepPassword = "password"
	firstStepGoogle   = "google"
	firstStepSetup    = "setup"
	// firstStepAdminLink is the set-up finished by the link of the first administrator (IssueFirstAdminLink).
	firstStepAdminLink = "admin-link"
)

// SecondStepRequired is how a first step answers for an account with a second factor: no session yet.
type SecondStepRequired struct {
	// Mark goes to the browser in a cookie, never in a URL or a body.
	Mark string
	// Redirect is where the finished sign-in lands.
	Redirect string
}

func (e *SecondStepRequired) Error() string { return "the second step of the sign-in is required" }

// secondStepMark is what the mark keeps; Attempts is counted in SQL.
type secondStepMark struct {
	UserID    uuid.UUID
	FirstStep string
	Redirect  string
}

// secondStepCeremony is the server half of a passkey answer to the second step.
type secondStepCeremony struct {
	UserID  uuid.UUID
	Mark    uuid.UUID
	Session webauthn.SessionData
}

// firstStepPassed is the single way a first step ends: a session for an account without a second factor, else the
// mark of the second step.
func (u *AuthUseCase) firstStepPassed(
	ctx context.Context,
	userID uuid.UUID,
	firstStep, redirect string,
	meta authModel.SessionMetadata,
) (string, error) {
	has, err := u.HasSecondFactor(ctx, userID)
	if err != nil {
		return "", err
	}
	if !has {
		if firstStep == firstStepAdminLink {
			// Only this session, and only for a short time, confirms the first factor without a letter.
			cookie, _, sErr := u.openSession(ctx, userID, meta, secondFactorModel.FirstAdminFactorTTL)
			return cookie, sErr
		}
		return u.createSession(ctx, userID, meta)
	}
	mark, err := u.createTemporalCodeTTL(ctx, temporalCodeModel.SignInSecondStepCodeType,
		secondStepMark{UserID: userID, FirstStep: firstStep, Redirect: redirect}, SecondStepTTL)
	if err != nil {
		return "", err
	}
	return "", &SecondStepRequired{Mark: mark, Redirect: redirect}
}

// openSecondStep reads a live mark without spending it.
func (u *AuthUseCase) openSecondStep(ctx context.Context, raw string) (uuid.UUID, secondStepMark, error) {
	expired := func(why string) error {
		return authModel.ErrAuthSecondStepExpired.WithError(errors.New("second step: " + why)).Err()
	}
	if !validTemporalCode(raw) {
		return uuid.Nil, secondStepMark{}, expired("no mark")
	}
	code, err := u.codes.GetByCode(ctx, hashTemporalCode(raw))
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, secondStepMark{}, expired("unknown mark")
		}
		return uuid.Nil, secondStepMark{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the sign-in mark").Err()
	}
	if code.Type != temporalCodeModel.SignInSecondStepCodeType || time.Now().After(code.ExpiresAt) {
		return uuid.Nil, secondStepMark{}, expired("expired mark")
	}
	var mark secondStepMark
	if err = json.Unmarshal(code.Data, &mark); err != nil {
		return uuid.Nil, secondStepMark{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sign-in mark").Err()
	}
	return code.ID, mark, nil
}

// SecondStepMethods are the answers the second step takes besides a recovery code.
type SecondStepMethods struct {
	TOTP    bool
	Passkey bool
}

// SecondStepState tells the second step screen what it may ask for.
func (u *AuthUseCase) SecondStepState(ctx context.Context, raw string) (SecondStepMethods, error) {
	_, mark, err := u.openSecondStep(ctx, raw)
	if err != nil {
		return SecondStepMethods{}, err
	}
	var out SecondStepMethods
	t, found, err := u.factors.GetTOTP(ctx, mark.UserID)
	if err != nil {
		return SecondStepMethods{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the authenticator").Err()
	}
	out.TOTP = found && t.ConfirmedAt != nil
	if u.requirePasskeys() == nil {
		creds, err := u.usablePasskeys(ctx, mark.UserID)
		if err != nil {
			return SecondStepMethods{}, err
		}
		out.Passkey = len(creds) > 0
	}
	return out, nil
}

// SecondStepTOTP finishes the sign-in with a code of the authenticator app. The code is taken like at a step-up, so it
// works once, here or there.
func (u *AuthUseCase) SecondStepTOTP(ctx context.Context, raw, code string, meta authModel.SessionMetadata) (string, string, error) {
	return u.finishSecondStep(ctx, raw, meta, secondFactorModel.MethodTOTP, func(_ uuid.UUID, user userModel.User) error {
		return u.verifyTOTP(ctx, user.ID, code)
	})
}

// BeginSecondStepPasskey starts a passkey answer: one of the person's own keys, with user verification.
func (u *AuthUseCase) BeginSecondStepPasskey(ctx context.Context, raw string) (PasskeyCeremony, error) {
	if err := u.requirePasskeys(); err != nil {
		return PasskeyCeremony{}, err
	}
	markID, mark, err := u.openSecondStep(ctx, raw)
	if err != nil {
		return PasskeyCeremony{}, err
	}
	assertion, session, err := u.beginOwnPasskey(ctx, mark.UserID)
	if err != nil {
		return PasskeyCeremony{}, err
	}
	return u.passkeyCeremonyOf(ctx, temporalCodeModel.PasskeyStepUpCodeType,
		secondStepCeremony{UserID: mark.UserID, Mark: markID, Session: *session}, assertion)
}

// SecondStepPasskey finishes the sign-in with a passkey.
func (u *AuthUseCase) SecondStepPasskey(
	ctx context.Context,
	raw, ceremonyID string,
	credential []byte,
	meta authModel.SessionMetadata,
) (string, string, error) {
	return u.finishSecondStep(ctx, raw, meta, secondFactorModel.MethodPasskey, func(markID uuid.UUID, user userModel.User) error {
		if err := u.requirePasskeys(); err != nil {
			return err
		}
		var ceremony secondStepCeremony
		if err := u.consumePasskeyCeremony(ctx, ceremonyID, temporalCodeModel.PasskeyStepUpCodeType, &ceremony); err != nil {
			return err
		}
		if ceremony.Mark != markID || ceremony.UserID != user.ID {
			return secondFactorModel.ErrStepUpFailed.WithError(errors.New("second step: ceremony of another sign-in")).Err()
		}
		parsed, err := protocol.ParseCredentialRequestResponseBytes(credential)
		if err != nil {
			return secondFactorModel.ErrStepUpFailed.WithError(err).Err()
		}
		return u.verifyOwnPasskey(ctx, user.ID, ceremony.Session, parsed)
	})
}

// SecondStepRecovery finishes the sign-in with a one-time recovery code when the second factor is lost. The session it
// opens may replace the factor; the use is journaled and mailed to the owner.
func (u *AuthUseCase) SecondStepRecovery(ctx context.Context, raw, code string, meta authModel.SessionMetadata) (string, string, error) {
	return u.finishSecondStep(ctx, raw, meta, secondFactorModel.MethodRecoveryCode, func(_ uuid.UUID, user userModel.User) error {
		return u.useRecoveryCode(ctx, user.ID, code)
	})
}

// finishSecondStep checks one answer and, when it is right, spends the mark and opens the one session of the sign-in,
// stepped up with what was just proven. Wrong answers count against the mark and against the sign-in lockout of the
// account.
func (u *AuthUseCase) finishSecondStep(
	ctx context.Context,
	raw string,
	meta authModel.SessionMetadata,
	method secondFactorModel.Method,
	verify func(markID uuid.UUID, user userModel.User) error,
) (sessionCookie, redirect string, err error) {
	markID, mark, err := u.openSecondStep(ctx, raw)
	if err != nil {
		return "", "", err
	}
	user, err := u.users.GetByID(ctx, mark.UserID)
	if err != nil {
		return "", "", model.ErrPlatform.WithError(err).WithMessage("Failed to get user").Err()
	}
	// The attempt log knows the password and the recovery code; a Google sign-in is logged only when a code is used.
	logged := ""
	switch {
	case method == secondFactorModel.MethodRecoveryCode:
		logged = attemptMethodRecoveryCode
	case mark.FirstStep == firstStepPassword:
		logged = attemptMethodPassword
	case mark.FirstStep == firstStepGoogle:
		logged = attemptMethodGoogle
	}
	if logged != "" {
		setAttemptUser, attemptDone := u.trackSignIn(logged, meta)
		setAttemptUser(user.ID)
		defer func() { attemptDone(err) }()
	}

	account := normalizeEmail(user.Email)
	wait, refund := u.limits.signInAccount.Take(account)
	if wait > 0 {
		return "", "", tooManyRequests(wait)
	}
	guessed := false // a wrong answer stays counted, anything else is given back
	defer func() {
		if err != nil && !guessed {
			refund()
		}
	}()
	taken, err := u.codes.CountAttempt(ctx, markID, temporalCodeModel.SignInSecondStepCodeType, secondStepAttempts)
	if err != nil {
		return "", "", model.ErrPlatform.WithError(err).WithMessage("Failed to count the answer").Err()
	}
	if !taken {
		return "", "", authModel.ErrAuthSecondStepExpired.WithError(errors.New("second step: no answers left")).Err()
	}
	if err = verify(markID, user); err != nil {
		if errors.Is(err, secondFactorModel.ErrStepUpFailed.Err()) || errors.Is(err, secondFactorModel.ErrRecoverySignInFailed.Err()) {
			guessed = true
		}
		return "", "", err
	}
	if err = refuseBlocked(&user); err != nil {
		return "", "", err
	}
	// Of two right answers at once one opens the session.
	claimed, err := u.codes.Delete(ctx, markID)
	if err != nil {
		return "", "", model.ErrPlatform.WithError(err).WithMessage("Failed to spend the sign-in mark").Err()
	}
	if claimed == 0 {
		return "", "", authModel.ErrAuthSecondStepExpired.WithError(errors.New("second step: the mark is spent")).Err()
	}
	cookie, sessionID, err := u.createSessionWithID(ctx, user.ID, meta)
	if err != nil {
		return "", "", err
	}
	if _, err = u.factors.SetStepUp(ctx, sessionID, user.ID, secondFactorModel.StepUp{At: time.Now(), Method: method}); err != nil {
		return "", "", model.ErrPlatform.WithError(err).WithMessage("Failed to record the step-up").Err()
	}
	u.limits.signInAccount.Reset(account)
	if method == secondFactorModel.MethodRecoveryCode {
		u.recoveryCodeUsed(ctx, user.ID, user.FirstName)
	}
	return cookie, u.resolveRedirect(mark.Redirect), nil
}
