package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// HeadAppointer names the head of an event that is being created, in the transaction of the creation; the follow-up it
// returns runs after the commit. The staff of the event wires it: its rules, journal and letters.
type HeadAppointer func(ctx context.Context, txRepo IRepository, eventID, actor uuid.UUID, email string) (AfterCommit, error)

// SetHeadAppointer wires the appointment of the head of a new event.
func (u *EventUseCase) SetHeadAppointer(appointer HeadAppointer) { u.headAppointer = appointer }

// withHeads fills the head of each view: the account that is the head, and the invitation of a head that waits.
func (u *EventUseCase) withHeads(ctx context.Context, views []*EventView) error {
	if len(views) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, 0, len(views))
	for _, view := range views {
		ids = append(ids, view.ID)
	}
	rows, err := u.repo.ListEventHeads(ctx, ids)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the heads of the events").Err()
	}
	heads := make(map[uuid.UUID]EventHeadView, len(rows))
	for _, row := range rows {
		heads[row.EventID] = EventHeadView{Email: row.Email, FirstName: row.FirstName, LastName: row.LastName,
			Assigned: row.UserID.Valid && row.Email != "", Inactive: row.Inactive, InvitedEmail: row.InvitedEmail}
	}
	for _, view := range views {
		if head, ok := heads[view.ID]; ok {
			view.Head = &head
		}
	}
	return nil
}

// SetEventHeadIn makes the person the one owner of the event inside a transaction the caller owns (and under the lock
// of the event staff). A former owner leaves the team: the membership and every role they held themself go, with the
// same follow-up as the removal of a moderator. Other people and their rights do not change. It returns the former owners.
func (u *EventUseCase) SetEventHeadIn(ctx context.Context, txRepo IRepository, eventID, userID uuid.UUID) ([]uuid.UUID, AfterCommit, error) {
	txCtx := context.WithValue(ctx, unitRepoKey{}, txRepo)
	managers := eventManagerRepo.New(txRepo)
	// The same lock the approval of a participant takes: a person approved at the same moment is not made the owner too.
	if err := managers.LockUser(txCtx, eventID, userID); err != nil {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the person").Err()
	}
	if current, err := participantRepo.New(txRepo).Get(txCtx, eventID, userID); err == nil && current.Status == participantModel.StatusApproved {
		return nil, nil, eventManagerModel.ErrEventManagerIsParticipant.Err()
	} else if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	rows, err := txRepo.ListEventHeadRows(txCtx, eventID)
	if err != nil {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the owner of the event").Err()
	}
	var former []uuid.UUID
	for _, id := range rows {
		if id == userID {
			continue
		}
		if err = txRepo.DeleteEventHeadRow(txCtx, postgres.DeleteEventHeadRowParams{EventID: eventID, UserID: id}); err != nil {
			return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to remove the former owner").Err()
		}
		if err = txRepo.DeleteUserEventGrants(txCtx, postgres.DeleteUserEventGrantsParams{EventID: eventID, UserID: id}); err != nil {
			return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to remove the roles of the former owner").Err()
		}
		former = append(former, id)
	}
	if err = txRepo.SetEventHeadRow(txCtx, postgres.SetEventHeadRowParams{EventID: eventID, UserID: userID}); err != nil {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to set the owner of the event").Err()
	}
	scoped := u.withTx(txRepo)
	if err = scoped.enqueueModeratorsChange(txCtx, eventID, userID, false); err != nil {
		return nil, nil, err
	}
	for _, id := range former {
		if err = scoped.enqueueModeratorsChange(txCtx, eventID, id, true); err != nil {
			return nil, nil, err
		}
	}
	after := func(ctx context.Context) error {
		for _, id := range former {
			if dropErr := u.dropPendingAfterCommit(eventID, id)(ctx); dropErr != nil {
				return dropErr
			}
		}
		return nil
	}
	return former, after, nil
}
