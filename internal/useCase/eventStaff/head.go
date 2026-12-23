package eventStaff

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	signalOutboxRepo "github.com/cybericebox/backend/internal/delivery/repository/signalOutboxRepo"
	"github.com/cybericebox/backend/internal/model"
	accessGroupModel "github.com/cybericebox/backend/internal/model/accessGroup"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	eventStaffModel "github.com/cybericebox/backend/internal/model/eventStaff"
	signalModel "github.com/cybericebox/backend/internal/model/signal"
	userModel "github.com/cybericebox/backend/internal/model/user"
	"github.com/cybericebox/backend/internal/model/usertext"
	signalUseCase "github.com/cybericebox/backend/internal/useCase/signal"
)

// MaxHeadReasonLength bounds the reason of a change of the head, in characters.
const MaxHeadReasonLength = 500

// HeadInput names the new head of an event.
type HeadInput struct {
	Email string
	// Reason is required when somebody else than the head changes it.
	Reason string
}

// HeadResult says what happened: the head changed, or an invitation waits and the former head stays until it is taken up.
type HeadResult struct {
	Email   string
	Pending bool
}

// mayAppoint reports whether the subject holds a key that moves the head of the event.
func (u *Staff) mayAppoint(ctx context.Context, s authz.Subject, eventID uuid.UUID) (bool, error) {
	return u.holdsAny(ctx, s, eventID, authz.EventOwnerTransfer, authz.EventsOwnerTransfer)
}

func (u *Staff) requireAppoint(ctx context.Context, s authz.Subject, eventID uuid.UUID) error {
	ok, err := u.mayAppoint(ctx, s, eventID)
	if err != nil {
		return err
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// headOf is the head of the event; uuid.Nil when it has none.
func headOf(ctx context.Context, repo Repository, eventID uuid.UUID) (uuid.UUID, error) {
	id, err := repo.GetEventHeadID(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, nil
	}
	if err != nil {
		return uuid.Nil, platformErr(err, "Failed to read the head of the event")
	}
	return id, nil
}

// SetHead makes the person with the address the one head of the event. An account that can hold access becomes the head
// at once; any other address gets an invitation, and the current head stays until that address signs in.
func (u *Staff) SetHead(ctx context.Context, eventID uuid.UUID, in HeadInput) (HeadResult, error) {
	s, err := caller(ctx)
	if err != nil {
		return HeadResult{}, err
	}
	addr, err := cleanEmail(in.Email)
	if err != nil {
		return HeadResult{}, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(in.Reason) > MaxHeadReasonLength {
		return HeadResult{}, eventStaffModel.ErrHeadReasonTooLong.Err()
	}
	if err = u.requireAppoint(ctx, s, eventID); err != nil {
		return HeadResult{}, err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return HeadResult{}, err
	}
	defer func() { _ = unit.Restore() }()
	if err = repo.LockEventStaff(txCtx, eventID); err != nil {
		return HeadResult{}, platformErr(err, "Failed to lock the staff of the event")
	}
	fresh, err := u.freshSubject(txCtx, repo, s)
	if err != nil {
		return HeadResult{}, err
	}
	if err = u.requireAppoint(txCtx, fresh, eventID); err != nil {
		return HeadResult{}, err
	}
	e, err := u.requireEvent(txCtx, repo, eventID)
	if err != nil {
		return HeadResult{}, err
	}
	current, err := headOf(txCtx, repo, eventID)
	if err != nil {
		return HeadResult{}, err
	}
	if current != s.UserID && in.Reason == "" {
		return HeadResult{}, eventStaffModel.ErrHeadReasonRequired.Err()
	}
	target := uuid.Nil
	acc, accErr := repo.AccessUserByEmail(txCtx, addr)
	switch {
	case accErr == nil:
		if acc.ID == current {
			return HeadResult{}, eventStaffModel.ErrAlreadyHead.Err()
		}
		if acc.Status == string(userModel.UserStatusActive) {
			target = acc.ID
		}
	case !errors.Is(accErr, pgx.ErrNoRows):
		return HeadResult{}, platformErr(accErr, "Failed to look the address up")
	}
	if target == uuid.Nil {
		send, inviteErr := u.InviteHeadIn(txCtx, repo, eventID, s.UserID, addr, in)
		if inviteErr != nil {
			return HeadResult{}, inviteErr
		}
		if err = u.save(unit, "Failed to save the invitation"); err != nil {
			return HeadResult{}, err
		}
		send(ctx)
		return HeadResult{Email: addr, Pending: true}, nil
	}
	after, err := u.assignHead(txCtx, repo, e, s.UserID, target, in.Reason)
	if err != nil {
		return HeadResult{}, err
	}
	// An invitation that waited for another person would take the role back.
	if _, err = repo.CloseHeadInvitations(txCtx, eventID); err != nil {
		return HeadResult{}, platformErr(err, "Failed to withdraw the earlier invitation")
	}
	if err = u.save(unit, "Failed to save the head of the event"); err != nil {
		return HeadResult{}, err
	}
	if err = runAfter(ctx, after); err != nil {
		return HeadResult{}, err
	}
	return HeadResult{Email: addr}, nil
}

// InviteHeadIn writes the invitation of a head inside a transaction the caller owns (and under the lock of the event
// staff); it replaces one that waited. The function it returns sends the letter, after the commit.
func (u *Staff) InviteHeadIn(ctx context.Context, repo Repository, eventID, actor uuid.UUID, addr string, in HeadInput) (func(context.Context), error) {
	e, err := u.requireEvent(ctx, repo, eventID)
	if err != nil {
		return nil, err
	}
	role := authz.EventOwner
	if err = u.checkInvitationLimits(ctx, repo, eventID, addr, role); err != nil {
		return nil, err
	}
	if _, err = repo.CloseHeadInvitations(ctx, eventID); err != nil {
		return nil, platformErr(err, "Failed to withdraw the earlier invitation")
	}
	id, err := repo.UpsertStaffInvitation(ctx, postgres.UpsertStaffInvitationParams{EventID: eventID, Email: addr, RoleKey: string(role),
		InvitedBy: nullID(actor), ValidUntil: u.now().Add(InvitationValidity)})
	if err != nil {
		return nil, platformErr(err, "Failed to write the invitation")
	}
	if err = repo.SetStaffInvitationHead(ctx, postgres.SetStaffInvitationHeadParams{Reason: in.Reason, ID: id}); err != nil {
		return nil, platformErr(err, "Failed to write the invitation")
	}
	// The attempt is stamped before the letter, like that of every invitation.
	if err = repo.InsertStaffLetterAttempt(ctx, postgres.InsertStaffLetterAttemptParams{EventID: eventID, Email: addr}); err != nil {
		return nil, platformErr(err, "Failed to record the attempt")
	}
	if err = u.headJournal(ctx, repo, eventID, actor, eventJournalModel.ActionStaffHeadInvited, id, nil,
		nil, in.Reason); err != nil {
		return nil, err
	}
	if err = u.accessLog(ctx, repo, actor, eventID, "invite", "invitation", id, string(role), in.Reason); err != nil {
		return nil, err
	}
	return func(ctx context.Context) { u.sendInvitation(ctx, e, id, addr, GrantInput{Email: addr, Role: role}) }, nil
}

func (u *Staff) headJournal(ctx context.Context, repo Repository, eventID, actor uuid.UUID, action string, objectID uuid.UUID, before, after eventJournalModel.Facts, reason string) error {
	return u.appendJournal(ctx, repo, eventJournalModel.Entry{EventID: eventID, ActorID: actor, Action: action,
		ObjectType: eventJournalModel.ObjectStaff, ObjectID: objectID, Before: before, After: after, Reason: reason})
}

// assignHead makes an account the head inside the open transaction: the membership, the journal of the event and of the
// access, and the notices to the new head and to the former ones. The function it returns runs after the commit.
func (u *Staff) assignHead(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, actor, target uuid.UUID, reason string) (func(context.Context) error, error) {
	if u.old == nil {
		return nil, model.ErrPlatform.WithMessage("The old staff model is not configured").Err()
	}
	previous, after, err := u.old.SetHead(ctx, repo, e.ID, target)
	if err != nil {
		return nil, err
	}
	if head, headErr := headOf(ctx, repo, e.ID); headErr != nil {
		return nil, headErr
	} else if head != target {
		return nil, model.ErrPlatform.WithError(fmt.Errorf("event %s: the grant of the head was not moved", e.ID)).WithMessage("Failed to move the head of the event").Err()
	}
	// The administrator of the platform appointing themselves is named as such, in the journal and in the letters.
	selfAppointed := actor == target
	var before eventJournalModel.Facts
	if len(previous) > 0 {
		before = eventJournalModel.Facts{"head": previous[0].String()}
	}
	facts := eventJournalModel.Facts{"self_appointed": selfAppointed}
	// The invitations of a former owner that still wait are the new owner's now, with the same role and end: they would
	// be refused at the sign-in otherwise, as their author holds nothing any more.
	var moved int64
	for _, former := range previous {
		n, moveErr := repo.ReassignStaffInvitations(ctx, postgres.ReassignStaffInvitationsParams{EventID: e.ID, FormerID: former, OwnerID: target})
		if moveErr != nil {
			return nil, platformErr(moveErr, "Failed to hand the waiting invitations over")
		}
		moved += n
	}
	if moved > 0 {
		facts["invitations_moved"] = moved
	}
	if err = u.headJournal(ctx, repo, e.ID, actor, eventJournalModel.ActionStaffHeadChanged, target, before, facts, reason); err != nil {
		return nil, err
	}
	for _, former := range previous {
		if err = u.accessLog(ctx, repo, actor, e.ID, "revoke", "user", former, string(authz.EventOwner), reason); err != nil {
			return nil, err
		}
	}
	if err = u.accessLog(ctx, repo, actor, e.ID, "grant", "user", target, string(authz.EventOwner), reason); err != nil {
		return nil, err
	}
	byThemselves := len(previous) > 0 && previous[0] == actor
	gained, lost := usertext.HeadAssignedNote, usertext.HeadPassedNote
	switch {
	case selfAppointed:
		gained, lost = usertext.HeadSelfAppointedNote, usertext.HeadSelfAppointedNote
	case !byThemselves:
		lost = usertext.HeadChangedByAdminNote
	}
	publisher := signalUseCase.NewPublisher(signalOutboxRepo.New(repo), u.now)
	notify := func(kind signalModel.Type, userID uuid.UUID, note string) error {
		if publishErr := publisher.Publish(ctx, kind, &signalModel.EventHeadPayload{ScopeEventID: e.ID, SubjectUserID: userID,
			EventTag: e.Tag, EventName: e.Name, Note: note}); publishErr != nil {
			return platformErr(publishErr, "Failed to publish the notice of the head")
		}
		return nil
	}
	if err = notify(signalModel.TypeEventHeadAssigned, target, gained); err != nil {
		return nil, err
	}
	for _, former := range previous {
		if err = notify(signalModel.TypeEventHeadRemoved, former, lost); err != nil {
			return nil, err
		}
	}
	return after, nil
}

// AppointAtCreationIn makes the person with the address the head of an event that is being created, in the transaction
// of the creation: an account that can hold access becomes the head at once, any other address gets an invitation. The
// function it returns runs after the commit.
func (u *Staff) AppointAtCreationIn(ctx context.Context, repo Repository, eventID, actor uuid.UUID, email string) (func(context.Context) error, error) {
	addr, err := cleanEmail(email)
	if err != nil {
		return nil, err
	}
	acc, accErr := repo.AccessUserByEmail(ctx, addr)
	if accErr != nil && !errors.Is(accErr, pgx.ErrNoRows) {
		return nil, platformErr(accErr, "Failed to look the address up")
	}
	if accErr == nil && acc.Status == string(userModel.UserStatusActive) {
		row, eventErr := u.requireEvent(ctx, repo, eventID)
		if eventErr != nil {
			return nil, eventErr
		}
		return u.assignHead(ctx, repo, row, actor, acc.ID, "")
	}
	send, err := u.InviteHeadIn(ctx, repo, eventID, actor, addr, HeadInput{Email: addr})
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context) error { send(ctx); return nil }, nil
}

// claimHead takes up the invitation of a head in the transaction of the sign-in's claim: the person who invited must
// still be able to appoint a head.
func (u *Staff) claimHead(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, inv postgres.ListClaimableStaffInvitationsRow, userID uuid.UUID) (func(context.Context) error, error) {
	if !inv.InvitedBy.Valid {
		return nil, u.refuse(ctx, repo, inv, "author")
	}
	author := authz.Subject{UserID: inv.InvitedBy.UUID, SignedIn: true}
	active, err := repo.IsActiveAccount(ctx, author.UserID)
	if err != nil {
		return nil, platformErr(err, "Failed to read the author of the invitation")
	}
	if active {
		if author.Version, err = repo.AccessUserVersion(ctx, author.UserID); err != nil {
			return nil, platformErr(err, "Failed to read the author of the invitation")
		}
		if active, err = u.mayAppoint(ctx, author, e.ID); err != nil {
			return nil, err
		}
	}
	if !active {
		return nil, u.refuse(ctx, repo, inv, "author")
	}
	reason, err := repo.GetStaffInvitationHead(ctx, inv.ID)
	if err != nil {
		return nil, platformErr(err, "Failed to read the invitation")
	}
	var after func(context.Context) error
	current, err := headOf(ctx, repo, e.ID)
	if err != nil {
		return nil, err
	}
	if current != userID {
		if after, err = u.assignHead(ctx, repo, e, author.UserID, userID, reason); err != nil {
			return nil, err
		}
	}
	if _, err = repo.CloseStaffInvitation(ctx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "claimed", Valid: true}, ClaimedBy: nullID(userID), ID: inv.ID}); err != nil {
		return nil, platformErr(err, "Failed to close the invitation")
	}
	return after, nil
}
