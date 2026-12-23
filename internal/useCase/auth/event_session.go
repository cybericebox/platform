package auth

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	authModel "github.com/cybericebox/backend/internal/model/auth"
	"github.com/cybericebox/backend/internal/model/rbac"
	userModel "github.com/cybericebox/backend/internal/model/user"
	sessionPkg "github.com/cybericebox/backend/internal/session"
)

// Sessions limited to one event: the sign-in with an entry code. The route gate (delivery/.../protection) decides
// what such a session may reach; this file decides who may have one and when it is over.

// eventSessionRefused marks an error of CreateEventSession as the person's refusal, not a failure of the platform.
type eventSessionRefused struct{ reason error }

func (e *eventSessionRefused) Error() string { return e.reason.Error() }
func (e *eventSessionRefused) Unwrap() error { return e.reason }

func eventSessionAccount(status userModel.UserStatus, role rbac.Role) authModel.EventSessionAccount {
	return authModel.EventSessionAccount{Role: role, Blocked: status == userModel.UserStatusBlocked}
}

// EventProfileStep is what the event asks an unfinished account before it opens.
type EventProfileStep struct {
	Required            bool
	FirstName, LastName string
	// Documents are the documents to accept: "terms", "privacy".
	Documents []string
}

// GetEventProfileStep tells what is still asked of the person of an event-only session.
func (u *AuthUseCase) GetEventProfileStep(ctx context.Context, userID uuid.UUID) (EventProfileStep, error) {
	user, err := u.users.GetByID(ctx, userID)
	if err != nil {
		return EventProfileStep{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get user for the event step").Err()
	}
	required := u.cfg.RequiredDocuments()
	return EventProfileStep{
		Required: user.EventStepRequired(required), FirstName: user.FirstName, LastName: user.LastName,
		Documents: userModel.CanonicalDocuments(required),
	}, nil
}

// CompleteEventProfileStep stores the name, if it was empty, and the accepted documents. The account stays as
// unfinished as it was.
func (u *AuthUseCase) CompleteEventProfileStep(ctx context.Context, userID uuid.UUID, firstName, lastName string, accepted []string) error {
	_, err := u.mutateUserReturning(ctx, userID, authModel.ErrAuthInvalidSession.Err(), func(user *userModel.User) error {
		return user.CompleteEventStep(firstName, lastName, accepted, u.cfg.RequiredDocuments(), time.Now())
	})
	return err
}

// eventSessionState is the per-request check of an event-only session. Whatever no longer holds makes it a dead
// session (401, cookie cleared); the reason goes to the log only.
func (u *AuthUseCase) eventSessionState(ctx context.Context, eventID, userID uuid.UUID, status userModel.UserStatus, role rbac.Role) (authModel.EventSessionState, error) {
	state, err := u.sessions.EventState(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return state, authModel.ErrAuthInvalidSession.WithError(errors.New("event of the session is gone")).Err()
		}
		return state, model.ErrPlatform.WithError(err).WithMessage("Failed to check the event session").Err()
	}
	if !state.Staff {
		if state.Staff, err = u.staffRights(ctx, userID); err != nil {
			return state, err
		}
	}
	if refusal := authModel.OpenEventSessionRefusal(eventSessionAccount(status, role), state, time.Now()); refusal != nil {
		return state, authModel.ErrAuthInvalidSession.WithError(refusal).Err()
	}
	return state, nil
}

// CreateEventSession opens a session of userID limited to eventID and returns its cookie. The person's earlier
// event-only sessions at that event end; their normal sessions are never touched, nor counted against
// SESSION_MAX_PER_USER. The caller has already established that this is the person.
func (u *AuthUseCase) CreateEventSession(ctx context.Context, userID, eventID uuid.UUID, meta authModel.SessionMetadata) (string, error) {
	if userID == uuid.Nil || eventID == uuid.Nil {
		return "", model.ErrPlatform.WithMessage("Event session without a user or an event").Err()
	}
	user, err := u.users.GetByID(ctx, userID)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to get user for the event session").Err()
	}
	state, err := u.sessions.EventState(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", &eventSessionRefused{reason: authModel.ErrAuthEventSessionEventOver.Err()}
		}
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to check the event session").Err()
	}
	if !state.Staff {
		if state.Staff, err = u.staffRights(ctx, userID); err != nil {
			return "", err
		}
	}
	now := time.Now()
	if refusal := authModel.EventSessionRefusal(eventSessionAccount(user.Status, user.Role), state, now); refusal != nil {
		return "", &eventSessionRefused{reason: refusal}
	}
	if err = u.RevokeEventSessions(ctx, userID, eventID); err != nil {
		return "", err
	}
	draft := authModel.NewSession(userID, meta, u.cfg.SessionIdleTTL, now)
	draft.EventID = eventID
	created, err := u.sessions.Create(ctx, draft)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to create session").Err()
	}
	ticket := sessionPkg.NewTicket(created.ID, userID, now, u.lifetimes())
	ticket.EventID = eventID
	cookie, err := u.rt.Codec.Seal(ticket)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to generate session cookie").Err()
	}
	return cookie, nil
}

// RevokeAllEventSessions ends every event-only session of one event (the switch went off).
func (u *AuthUseCase) RevokeAllEventSessions(ctx context.Context, eventID uuid.UUID) error {
	if _, err := u.noted(u.sessions.RevokeAllAtEvent(ctx, eventID, u.lifetimes())); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to revoke event sessions").Err()
	}
	return nil
}

// RevokeEventSessions ends the event-only sessions of a person at one event.
func (u *AuthUseCase) RevokeEventSessions(ctx context.Context, userID, eventID uuid.UUID) error {
	if _, err := u.noted(u.sessions.RevokeForUserAtEvent(ctx, userID, eventID, u.lifetimes())); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to revoke event sessions").Err()
	}
	return nil
}
