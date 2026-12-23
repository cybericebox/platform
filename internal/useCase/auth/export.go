package auth

import (
	"context"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/model"
	authModel "github.com/cybericebox/backend/internal/model/auth"
	"github.com/cybericebox/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/backend/internal/model/user"
)

// One person may download their data dataExportLimit times in dataExportInterval: a file the browser did not save can be
// asked for again.
const (
	dataExportLimit    = 5
	dataExportInterval = 10 * time.Minute
)

// requireRecentSignIn is the "fresh session" check of a sensitive action that has no password to send (a plain
// download link): the sign-in must be from the last minutes, or this session must have been confirmed
// (POST /auth/step-up) in the last StepUpWindow. Otherwise the client asks the person to confirm or to sign in again.
// The step-up itself keeps its rules: an account with a second factor cannot make one with the password.
func (u *AuthUseCase) requireRecentSignIn(ctx context.Context) error {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok || claims.SessionID == uuid.Nil {
		return authModel.ErrAuthReauthRequired.Err()
	}
	if !claims.SignedInAt.IsZero() && time.Since(claims.SignedInAt) <= recentSignInWindow {
		return nil
	}
	s, err := u.stepUpOf(ctx, claims.SessionID)
	if err != nil {
		return err
	}
	if s.Fresh(time.Now(), secondFactorModel.StepUpWindow) {
		return nil
	}
	return authModel.ErrAuthReauthRequired.Err()
}

// ExportMyData collects what the platform stores about the signed-in person: profile, the ways to sign in (kind,
// name, dates; never a hash or key), active sessions, event participations, teams (by title), their own flag
// submissions and form answers, invitations and the inbox. Nothing about other people is read. At most dataExportLimit
// times in dataExportInterval per person, and only on a fresh sign-in or a fresh confirmation of the session.
func (u *AuthUseCase) ExportMyData(
	ctx context.Context,
	userID uuid.UUID,
) (*userModel.DataExport, error) {
	if err := u.requireRecentSignIn(ctx); err != nil {
		return nil, err
	}
	if ok, wait := u.limits.dataExport.Allow(userID.String()); !ok {
		return nil, tooManyRequests(wait)
	}

	user, err := u.users.GetByID(ctx, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get user").Err()
	}
	roles, err := u.users.RolesOf(ctx, []uuid.UUID{userID})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the roles of the user").Err()
	}
	out := &userModel.DataExport{
		ExportedAt: time.Now().UTC(),
		Profile: userModel.ExportProfile{
			ID:        user.ID,
			Email:     user.Email,
			FirstName: user.FirstName,
			LastName:  user.LastName,
			Role:           strings.Join(roles[userID], ", "),
			Status:         string(user.Status),
			EmailConfirmed: user.EmailConfirmed,
			CreatedAt:      user.CreatedAt,
			LastSeen:       user.LastSeen,
			TosAcceptedAt:  user.TosAcceptedAt,
			LegalDocuments: user.LegalDocuments,
		},
		SignInMethods: []userModel.ExportSignInMethod{},
	}
	if user.HasPassword() {
		out.SignInMethods = append(
			out.SignInMethods,
			userModel.ExportSignInMethod{Type: "password"},
		)
	}
	providers, err := u.users.ListProviders(ctx, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to get user providers").
			Err()
	}
	for _, provider := range providers {
		out.SignInMethods = append(out.SignInMethods, userModel.ExportSignInMethod{Type: provider})
	}
	passkeys, err := u.passkeys.ListByUser(ctx, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list passkeys").Err()
	}
	for _, p := range passkeys {
		created := p.CreatedAt
		out.SignInMethods = append(out.SignInMethods, userModel.ExportSignInMethod{
			Type: "passkey", Name: p.Name, CreatedAt: &created, LastUsedAt: p.LastUsedAt,
		})
	}

	sessions, err := u.sessions.ListByUser(ctx, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list sessions").Err()
	}
	out.Sessions = make([]userModel.ExportSession, 0, len(sessions))
	for _, s := range sessions {
		out.Sessions = append(out.Sessions, userModel.ExportSession{
			UserAgent: s.Metadata.UserAgent, IP: authModel.SessionIP(s.Metadata.IP),
			CreatedAt: s.CreatedAt, LastSeen: s.LastSeen,
		})
	}

	if err = u.exports.Fill(ctx, userID, out); err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to collect user data").
			Err()
	}
	return out, nil
}
