package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventSignInRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/sessionRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// The organizer's side of the sign-in by entry code: the switch of the event and the code of a person.

// EventSessions ends the sessions that entry codes opened.
type EventSessions interface {
	RevokeEventSessions(ctx context.Context, userID, eventID uuid.UUID) error
	RevokeAllEventSessions(ctx context.Context, eventID uuid.UUID) error
}

// SetEntryCodes wires the sign-in by code: the HMAC keys and the sessions it opens.
func (u *EventUseCase) SetEntryCodes(keys authModel.EntryCodeKeys, sessions EventSessions) {
	u.entryKeys, u.eventSessions = keys, sessions
}

// SignInCodeView is a code just issued, shown once.
type SignInCodeView struct {
	Code      string
	ExpiresAt time.Time
}

// SignInCodeEnabled reports the switch of the event.
func (u *EventUseCase) SignInCodeEnabled(ctx context.Context, eventID uuid.UUID) (bool, error) {
	enabled, err := eventSignInRepo.New(u.repo).Enabled(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, nil
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sign-in by code").Err()
	}
	return enabled, nil
}

// SetSignInCodeEnabled turns the entry code of the event on or off. Off forgets the live codes and ends every session
// they opened.
func (u *EventUseCase) SetSignInCodeEnabled(ctx context.Context, eventID uuid.UUID, enabled bool) error {
	// The switch lives in the settings row, which an event may not have yet.
	config, err := u.GetEventConfig(ctx, eventID)
	if err != nil {
		return err
	}
	if enabled && config.Venue == eventConfigModel.VenueOnline {
		return eventConfigModel.ErrSignInCodeOnline.Err()
	}
	err = u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		codes := eventSignInRepo.New(tx.repo)
		was, err := codes.Enabled(ctx, eventID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to read the sign-in by code").Err()
		}
		if was == enabled {
			return nil
		}
		if err = codes.SetEnabled(ctx, eventID, enabled); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to switch the sign-in by code").Err()
		}
		if !enabled {
			if err = codes.DeleteCodes(ctx, eventID); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to delete the entry codes").Err()
			}
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionSignInCodeSwitched,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID,
			Before: eventJournalModel.Facts{"enabled": was}, After: eventJournalModel.Facts{"enabled": enabled}})
	})
	if err != nil || enabled || u.eventSessions == nil {
		return err
	}
	return u.eventSessions.RevokeAllEventSessions(ctx, eventID)
}

// closeSignInCodes forgets the live codes and records that the sign-in by code went off with the event going online; the
// switch itself is turned off by the write of the settings.
func (u *EventUseCase) closeSignInCodes(ctx context.Context, eventID uuid.UUID) error {
	if err := eventSignInRepo.New(u.repo).DeleteCodes(ctx, eventID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete the entry codes").Err()
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionSignInCodeSwitched,
		ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID,
		Before: eventJournalModel.Facts{"enabled": true}, After: eventJournalModel.Facts{"enabled": false}})
}

// IssueSignInCode gives a participant or invited person a new entry code. It replaces the one before and ends the
// sessions earlier codes opened for them. Staff and platform roles get none, and nobody issues one to themself.
func (u *EventUseCase) IssueSignInCode(ctx context.Context, eventID, userID, actorID uuid.UUID) (SignInCodeView, error) {
	if len(u.entryKeys) == 0 {
		return SignInCodeView{}, model.ErrPlatform.WithMessage("Sign-in by code has no key").Err()
	}
	if userID == actorID {
		return SignInCodeView{}, authModel.ErrAuthEntryCodeForSelf.Err()
	}
	code, err := authModel.NewEntryCode()
	if err != nil {
		return SignInCodeView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to make an entry code").Err()
	}
	now := time.Now()
	view := SignInCodeView{Code: authModel.FormatEntryCode(code), ExpiresAt: now.Add(authModel.EntryCodeTTL)}
	err = u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		user, err := tx.users.GetByID(ctx, userID)
		if err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return participantModel.ErrParticipantNotFound.Err()
			}
			return model.ErrPlatform.WithError(err).WithMessage("Failed to get the person").Err()
		}
		state, err := sessionRepo.New(tx.repo).EventState(ctx, eventID, userID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to check the person at the event").Err()
		}
		account := authModel.EventSessionAccount{Blocked: user.Status == userModel.UserStatusBlocked}
		if refusal := authModel.EventSessionRefusal(account, state, now); refusal != nil {
			return refusal
		}
		if err = eventSignInRepo.New(tx.repo).Put(ctx, eventID, userID, actorID, u.entryKeys.Hash(eventID, code), now, view.ExpiresAt); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to store the entry code").Err()
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionParticipantCodeIssued,
			ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID})
	})
	if err != nil {
		return SignInCodeView{}, err
	}
	if u.eventSessions != nil {
		if err = u.eventSessions.RevokeEventSessions(ctx, userID, eventID); err != nil {
			return SignInCodeView{}, err
		}
	}
	return view, nil
}
