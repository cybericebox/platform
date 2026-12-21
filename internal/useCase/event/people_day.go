package event

import (
	"context"
	"errors"
	"net/mail"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/participantRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/backend/internal/model"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	eventTeamModel "github.com/cybericebox/backend/internal/model/eventTeam"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	userModel "github.com/cybericebox/backend/internal/model/user"
)

// The organiser's operations on people on the day of the event (spec event-redesign.md, «Organiser»). Most of them exist
// already (invitations.go, team.go); this file adds the one that did not: replacing a person in a team in one step.
//
// The rule behind it: an organiser never gets into an existing account. The participation is moved and nothing about the
// account changes (no address, no session). Nothing here answers whether an address that is not yet in the event has an account.

// PeopleLogEntry is one line of the log of the organiser's actions about people. Facts never hold a name or an address: a
// person and a team are named by id only.
type PeopleLogEntry struct {
	Action      string
	ObjectType  string
	ObjectID    uuid.UUID
	ObjectLabel string
	Before      map[string]any
	After       map[string]any
	Reason      string
}

// Actions this file writes. The event journal's list is the contract (add, never rename); this one is new.
const (
	PeopleActionReplaced = "participant.replaced"
)

// SetPeopleLog wires the log of actions. It is called with the transaction's context from inside the unit of work, so an
// implementation that writes to the event journal joins the transaction of the change it records. Nil keeps only the admin
// audit entry the route writes.
func (u *EventUseCase) SetPeopleLog(fn func(ctx context.Context, eventID uuid.UUID, entry PeopleLogEntry) error) {
	u.peopleLog = fn
}

func (u *EventUseCase) logPeople(ctx context.Context, eventID uuid.UUID, entry PeopleLogEntry) error {
	if u.peopleLog == nil {
		return nil
	}
	if err := u.peopleLog(ctx, eventID, entry); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to write the log of actions").Err()
	}
	return nil
}

// staffInTransaction says whether the person is event staff, looking on the repository of the transaction.
func staffInTransaction(ctx context.Context, repo IRepository, eventID, userID uuid.UUID) (bool, error) {
	_, err := eventManagerRepo.New(repo).Get(ctx, eventID, userID)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, eventManagerModel.ErrEventManagerNotFound.Err()) || repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check event staff membership").Err()
}

// ReplaceMemberInput is the person who takes the place: the account is found or made by the address, as in an invitation.
type ReplaceMemberInput struct {
	Email, FirstName, LastName string
	// Fields are the answers of the registration form the organiser fills in for the new person.
	Fields map[string]any
	// NoEmail sends no mail: the organiser tells the person to come in or hands them an invitation by other means.
	NoEmail bool
	// AcceptNow accepts the invitation for the new person at once, so the place is theirs without waiting for the page.
	AcceptNow bool
}

// ReplaceMemberResult is what the organiser may be told: the new person's id and what happened to the place.
type ReplaceMemberResult struct {
	UserID uuid.UUID
	// Captain: the place was the captain's and is now the new person's.
	Captain bool
	// Accepted: the invitation was accepted for the new person (AcceptNow).
	Accepted bool
}

// ReplaceTeamMember takes a person out of a team and puts another in their place, in one step and one transaction. The new
// person gets an invitation to the team (the place is reserved at once; the captain's place stays the captain's). What the
// old person loses, at once: the place and, in a formed team, the participation in the event, so every route of the event
// stops answering them; their stand access (the team's lab access is re-synced) and their VPN profile and lab client.
// Their account is not touched: no session ended, no address changed. A person who is already in the event is moved with
// MoveParticipantToTeam, not replaced in. Route gate: events.write (event.requireManage).
func (u *EventUseCase) ReplaceTeamMember(ctx context.Context, eventID, teamID, oldUserID, by uuid.UUID, in ReplaceMemberInput) (ReplaceMemberResult, error) {
	email := userModel.NormalizeEmail(in.Email)
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || len(email) > 254 {
		return ReplaceMemberResult{}, participantModel.ErrInvitationEmailInvalid.Err()
	}
	first, last := strings.TrimSpace(in.FirstName), strings.TrimSpace(in.LastName)
	if err = userModel.ValidName(first, last); err != nil {
		return ReplaceMemberResult{}, err
	}
	if u.uow == nil || (!in.NoEmail && (u.invitationNotifier == nil || u.setupTokens == nil || u.eventDomain == "" || u.idHost == "")) {
		return ReplaceMemberResult{}, model.ErrPlatform.WithMessage("Event invitation dependencies are not configured").Err()
	}
	var form *eventFormRepo.Version
	if len(in.Fields) > 0 {
		if form, err = prefillForm(ctx, u.forms, eventID); err != nil {
			return ReplaceMemberResult{}, err
		}
		if !validatePrefill(form, in.Fields) {
			return ReplaceMemberResult{}, participantModel.ErrParticipantAnswersInvalid.Err()
		}
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return ReplaceMemberResult{}, err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return ReplaceMemberResult{}, err
	}
	teams, participants, users := eventTeamRepo.New(txRepo), participantRepo.New(txRepo), userRepo.New(txRepo)
	team, err := teamOrNotFound(txCtx, teams, eventID, teamID)
	if err != nil {
		return ReplaceMemberResult{}, err
	}
	if team.Moderators {
		return ReplaceMemberResult{}, eventTeamModel.ErrEventTeamModeratorsLocked.Err()
	}
	if team.Individual {
		return ReplaceMemberResult{}, eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	old, err := participants.Get(txCtx, eventID, oldUserID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ReplaceMemberResult{}, participantModel.ErrParticipantNotFound.Err()
		}
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if old.TeamID == nil || *old.TeamID != teamID || old.Status != participantModel.StatusApproved {
		return ReplaceMemberResult{}, participantModel.ErrParticipantTeamInvalid.Err()
	}
	wasCaptain := team.IsCaptain(oldUserID)
	formed, err := teamFormedNow(txCtx, txRepo, eventID, team, time.Now())
	if err != nil {
		return ReplaceMemberResult{}, err
	}

	// The old person leaves: the place is freed (and with it the seat the new invitation takes), the participation of a
	// formed team's member ends with it, as with every removal of a member of a formed team.
	if affected, removeErr := teams.TryRemoveMember(txCtx, eventID, teamID, time.Now()); removeErr != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(removeErr).WithMessage("Failed to remove team member").Err()
	} else if affected == 0 {
		return ReplaceMemberResult{}, participantModel.ErrParticipantTeamInvalid.Err()
	}
	if affected, clearErr := participants.ClearTeam(txCtx, eventID, oldUserID, teamID); clearErr != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(clearErr).WithMessage("Failed to clear participant team").Err()
	} else if affected == 0 {
		return ReplaceMemberResult{}, participantModel.ErrParticipantTeamInvalid.Err()
	}
	if formed {
		if err = removeFromEvent(txCtx, participants, old, time.Now()); err != nil {
			return ReplaceMemberResult{}, err
		}
	}
	if err = u.requireTeamSeat(txCtx, txRepo, eventID, teamID); err != nil {
		return ReplaceMemberResult{}, err
	}

	// The new person: the account of the address, found or made; the answer is the same either way.
	e, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	user, err := users.GetByEmail(txCtx, email)
	if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
		pending := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, time.Now().UTC())
		pending.FirstName, pending.LastName = first, last
		user, err = users.Create(txCtx, pending)
	}
	if err != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to prepare invited account").Err()
	}
	if user.ID == oldUserID {
		return ReplaceMemberResult{}, participantModel.ErrAlreadyParticipant.Err()
	}
	// A blocked or deleted account is refused like any other failure of an invitation: nothing says what the account is.
	if user.Status != userModel.UserStatusActive && user.Status != userModel.UserStatusIncomplete {
		return ReplaceMemberResult{}, participantModel.ErrInvitationRequired.Err()
	}
	if staff, staffErr := staffInTransaction(txCtx, txRepo, eventID, user.ID); staffErr != nil {
		return ReplaceMemberResult{}, staffErr
	} else if staff {
		return ReplaceMemberResult{}, registerError(ReasonStaff)
	}
	if _, ok, inviteErr := participants.Invite(txCtx, eventID, user.ID, by, uuid.NullUUID{UUID: teamID, Valid: true}, time.Now().UTC()); inviteErr != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(inviteErr).WithMessage("Failed to create participant invitation").Err()
	} else if !ok {
		return ReplaceMemberResult{}, participantModel.ErrAlreadyParticipant.Err()
	}
	if len(in.Fields) > 0 && form != nil {
		if err = savePrefilledAnswers(txCtx, eventFormRepo.New(txRepo), eventID, user.ID, *form, in.Fields, time.Now().UTC()); err != nil {
			return ReplaceMemberResult{}, err
		}
	}
	if in.NoEmail {
		if _, err = users.MarkInvitationSent(txCtx, user.ID, time.Now().UTC()); err != nil {
			return ReplaceMemberResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record invitation").Err()
		}
	}
	// The captain's place goes to the new person, who takes the seat on accepting (joinInvitedTeam reads it from the team).
	if wasCaptain {
		fresh, getErr := teams.GetByID(txCtx, eventID, teamID)
		if getErr != nil {
			return ReplaceMemberResult{}, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event team").Err()
		}
		if err = moveCaptaincy(txCtx, txRepo, fresh, oldUserID, user.ID); err != nil {
			return ReplaceMemberResult{}, err
		}
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, time.Now()); err != nil {
		return ReplaceMemberResult{}, err
	}
	if err = u.logPeople(txCtx, eventID, PeopleLogEntry{
		Action: PeopleActionReplaced, ObjectType: "participant", ObjectID: oldUserID,
		Before: map[string]any{"team_id": teamID.String(), "captain": wasCaptain},
		After:  map[string]any{"replaced_by": user.ID.String(), "left_event": formed},
	}); err != nil {
		return ReplaceMemberResult{}, err
	}
	if err = unit.Save(); err != nil {
		return ReplaceMemberResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to replace the team member").Err()
	}

	// After the commit: what lives outside the database. A failure here never undoes the replacement; the organiser can
	// send the link again or hand it over.
	u.dropMemberLabClient(ctx, eventID, teamID, oldUserID)
	u.revokeSetupLink(ctx, eventID, oldUserID)
	result := ReplaceMemberResult{UserID: user.ID, Captain: wasCaptain}
	if !in.NoEmail {
		if _, err = u.sendParticipantInvitation(ctx, e, user, true, team.Name, by); err != nil {
			return result, err
		}
	}
	if in.AcceptNow {
		if _, err = u.acceptParticipantInvitation(ctx, eventID, user.ID, by); err != nil {
			return result, err
		}
		result.Accepted = true
	}
	return result, nil
}
