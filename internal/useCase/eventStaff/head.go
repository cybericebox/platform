package eventStaff

import (
	"context"
	"errors"
	"fmt"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/model"
	accessGroupModel "github.com/cybericebox/backend/internal/model/accessGroup"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	eventStaffModel "github.com/cybericebox/backend/internal/model/eventStaff"
	userModel "github.com/cybericebox/backend/internal/model/user"
)

// HeadResult says what happened: the owner is set, or an invitation waits.
type HeadResult struct {
	Email   string
	Pending bool
}

// requireAppoint: only the platform names or corrects the owner of an event (there is no owner who could).
func (u *Staff) requireAppoint(ctx context.Context, s authz.Subject, eventID uuid.UUID) error {
	ok, err := u.holdsAny(ctx, s, eventID, authz.EventsOwnerTransfer)
	if err != nil {
		return err
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// headOf is the owner of the event; uuid.Nil when it has none.
func headOf(ctx context.Context, repo Repository, eventID uuid.UUID) (uuid.UUID, error) {
	id, err := repo.GetEventHeadID(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, nil
	}
	if err != nil {
		return uuid.Nil, platformErr(err, "Failed to read the owner of the event")
	}
	return id, nil
}

// SetHead names the owner of an event that has none: the correction of the address of an invitation that nobody took up.
// An account that can hold access becomes the owner at once; any other address gets an invitation that replaces the one
// that waited. An event that has an owner is refused: the owner is never changed.
func (u *Staff) SetHead(ctx context.Context, eventID uuid.UUID, email string) (HeadResult, error) {
	s, err := caller(ctx)
	if err != nil {
		return HeadResult{}, err
	}
	addr, err := cleanEmail(email)
	if err != nil {
		return HeadResult{}, err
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
	if current, headErr := headOf(txCtx, repo, eventID); headErr != nil {
		return HeadResult{}, headErr
	} else if current != uuid.Nil {
		return HeadResult{}, eventStaffModel.ErrAlreadyHead.Err()
	}
	after, pending, err := u.nameHead(txCtx, repo, eventID, s.UserID, addr)
	if err != nil {
		return HeadResult{}, err
	}
	if err = u.save(unit, "Failed to save the owner of the event"); err != nil {
		return HeadResult{}, err
	}
	if err = runAfter(ctx, after); err != nil {
		return HeadResult{}, err
	}
	return HeadResult{Email: addr, Pending: pending}, nil
}

// AppointAtCreationIn names the owner of an event that is being created, in the transaction of the creation; the
// function it returns runs after the commit.
func (u *Staff) AppointAtCreationIn(ctx context.Context, repo Repository, eventID, actor uuid.UUID, email string) (func(context.Context) error, error) {
	addr, err := cleanEmail(email)
	if err != nil {
		return nil, err
	}
	after, _, err := u.nameHead(ctx, repo, eventID, actor, addr)
	return after, err
}

// nameHead makes the account of the address the owner, or writes the invitation of the address, in the open transaction.
func (u *Staff) nameHead(ctx context.Context, repo Repository, eventID, actor uuid.UUID, addr string) (func(context.Context) error, bool, error) {
	e, err := u.requireEvent(ctx, repo, eventID)
	if err != nil {
		return nil, false, err
	}
	acc, accErr := repo.AccessUserByEmail(ctx, addr)
	if accErr != nil && !errors.Is(accErr, pgx.ErrNoRows) {
		return nil, false, platformErr(accErr, "Failed to look the address up")
	}
	if accErr == nil && acc.Status == string(userModel.UserStatusActive) {
		// An invitation that waited for another address is of no use any more.
		if _, err = repo.CloseHeadInvitations(ctx, eventID); err != nil {
			return nil, false, platformErr(err, "Failed to withdraw the earlier invitation")
		}
		after, err := u.assignHead(ctx, repo, e, actor, acc.ID)
		return after, false, err
	}
	send, err := u.inviteHead(ctx, repo, e, actor, addr)
	if err != nil {
		return nil, false, err
	}
	return func(ctx context.Context) error { send(ctx); return nil }, true, nil
}

// inviteHead writes the invitation of the owner; it replaces one that waited. The function it returns sends the letter,
// after the commit.
func (u *Staff) inviteHead(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, actor uuid.UUID, addr string) (func(context.Context), error) {
	role := authz.EventOwner
	if err := u.checkInvitationLimits(ctx, repo, e.ID, addr, role); err != nil {
		return nil, err
	}
	if _, err := repo.CloseHeadInvitations(ctx, e.ID); err != nil {
		return nil, platformErr(err, "Failed to withdraw the earlier invitation")
	}
	id, err := repo.UpsertStaffInvitation(ctx, postgres.UpsertStaffInvitationParams{EventID: e.ID, Email: addr, RoleKey: string(role),
		InvitedBy: nullID(actor), ValidUntil: u.now().Add(InvitationValidity)})
	if err != nil {
		return nil, platformErr(err, "Failed to write the invitation")
	}
	// The attempt is stamped before the letter, like that of every invitation.
	if err = repo.InsertStaffLetterAttempt(ctx, postgres.InsertStaffLetterAttemptParams{EventID: e.ID, Email: addr}); err != nil {
		return nil, platformErr(err, "Failed to record the attempt")
	}
	if err = u.journal(ctx, repo, e.ID, actor, eventJournalModel.ActionStaffInvited, id, nil, eventJournalModel.Facts{"role": string(role)}); err != nil {
		return nil, err
	}
	if err = u.accessLog(ctx, repo, actor, e.ID, "invite", "invitation", id, string(role), ""); err != nil {
		return nil, err
	}
	return func(ctx context.Context) { u.sendInvitation(ctx, e, id, addr, GrantInput{Email: addr, Role: role}) }, nil
}

// assignHead makes an account the owner inside the open transaction: the membership, the journal of the event and of the
// access, and the notice to the owner. The function it returns runs after the commit.
func (u *Staff) assignHead(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, actor, target uuid.UUID) (func(context.Context) error, error) {
	if u.old == nil {
		return nil, model.ErrPlatform.WithMessage("The old staff model is not configured").Err()
	}
	after, err := u.old.SetHead(ctx, repo, e.ID, target)
	if err != nil {
		return nil, err
	}
	if head, headErr := headOf(ctx, repo, e.ID); headErr != nil {
		return nil, headErr
	} else if head != target {
		return nil, model.ErrPlatform.WithError(fmt.Errorf("event %s: the grant of the owner was not written", e.ID)).WithMessage("Failed to set the owner of the event").Err()
	}
	facts := eventJournalModel.Facts{"role": string(authz.EventOwner), "until": false}
	// An administrator who names themself is named as such in the journal.
	if actor == target {
		facts["self"] = true
	}
	if err = u.journal(ctx, repo, e.ID, actor, eventJournalModel.ActionStaffSet, target, nil, facts); err != nil {
		return nil, err
	}
	if err = u.accessLog(ctx, repo, actor, e.ID, "grant", "user", target, string(authz.EventOwner), ""); err != nil {
		return nil, err
	}
	if err = u.notify(ctx, repo, e, target, authz.EventOwner); err != nil {
		return nil, err
	}
	return after, nil
}

// claimHead takes up the invitation of the owner in the transaction of the sign-in's claim: the person who invited must
// still be able to name an owner, and the event must still have none.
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
		switch err = u.requireAppoint(ctx, author, e.ID); {
		case errors.Is(err, accessGroupModel.ErrNotHeld.Err()):
			active = false
		case err != nil:
			return nil, err
		}
	}
	if !active {
		return nil, u.refuse(ctx, repo, inv, "author")
	}
	current, err := headOf(ctx, repo, e.ID)
	if err != nil {
		return nil, err
	}
	if current != uuid.Nil && current != userID {
		return nil, u.refuse(ctx, repo, inv, "role")
	}
	var after func(context.Context) error
	if current == uuid.Nil {
		if after, err = u.assignHead(ctx, repo, e, author.UserID, userID); err != nil {
			return nil, err
		}
	}
	if _, err = repo.CloseStaffInvitation(ctx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "claimed", Valid: true}, ClaimedBy: nullID(userID), ID: inv.ID}); err != nil {
		return nil, platformErr(err, "Failed to close the invitation")
	}
	return after, nil
}
