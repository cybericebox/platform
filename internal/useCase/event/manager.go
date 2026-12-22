package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	vpnModel "github.com/cybericebox/backend/internal/model/vpn"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/model/rbac"
	signalModel "github.com/cybericebox/backend/internal/model/signal"
	"github.com/cybericebox/backend/internal/model/usertext"
)

// ListEventManagers lists every event-local management membership. The event
// lookup makes an empty manager list distinguishable from an unknown event.
func (u *EventUseCase) ListEventManagers(ctx context.Context, eventID uuid.UUID) ([]EventManagerView, error) {
	if _, err := u.events.GetByID(ctx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventModel.ErrEventNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	items, err := u.managers.List(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event managers").Err()
	}
	views := make([]EventManagerView, 0, len(items))
	for _, item := range items {
		views = append(views, EventManagerView{UserID: item.UserID, Role: int16(item.Role), CreatedAt: item.CreatedAt})
	}
	return views, nil
}

// SetEventManager grants or changes a non-owner management membership. The
// original owner is immutable through this API, preventing an administrator
// from accidentally orphaning an event's management boundary.
func (u *EventUseCase) SetEventManager(ctx context.Context, eventID uuid.UUID, in SetEventManagerInput) (EventManagerView, error) {
	role := eventManagerModel.Role(in.Role)
	if role == eventManagerModel.RoleOwner {
		return EventManagerView{}, eventManagerModel.ErrEventManagerOwnerProtected.Err()
	}
	membership, err := eventManagerModel.New(eventID, in.UserID, role, time.Now())
	if err != nil {
		return EventManagerView{}, err
	}
	if u.signalPublishers == nil {
		if err = u.rejectApprovedParticipant(ctx, eventID, in.UserID); err != nil {
			return EventManagerView{}, err
		}
		if role == eventManagerModel.RoleViewer {
			if err = u.rejectRedundantViewer(ctx, in.UserID); err != nil {
				return EventManagerView{}, err
			}
		}
		prev, prevErr := u.managers.Get(ctx, eventID, in.UserID)
		var value eventManagerModel.EventManager
		if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
			var upsertErr error
			if value, upsertErr = tx.managers.Upsert(txCtx, membership); upsertErr != nil {
				if repositoryTools.IsObjectNotFoundError(upsertErr) {
					return eventManagerModel.ErrEventManagerOwnerProtected.Err()
				}
				return model.ErrPlatform.WithError(upsertErr).WithMessage("Failed to set event manager").Err()
			}
			return u.journalStaffSet(txCtx, eventID, in.UserID, prev, prevErr == nil, role)
		}); err != nil {
			return EventManagerView{}, err
		}
		if prevErr == nil && prev.Role == eventManagerModel.RoleManager && role == eventManagerModel.RoleViewer {
			u.dropModeratorLabClient(ctx, eventID, in.UserID)
		}
		return EventManagerView{UserID: value.UserID, Role: int16(value.Role), CreatedAt: value.CreatedAt}, u.requestModeratorsLabAccess(ctx, eventID)
	}
	if u.uow == nil {
		return EventManagerView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventManagerView{}, err
	}
	defer unit.Restore()
	view, after, err := u.SetEventManagerIn(txCtx, txRepo, eventID, in)
	if err != nil {
		return EventManagerView{}, err
	}
	if after == nil {
		// The role was held already: nothing was written.
		return view, nil
	}
	if err = unit.Save(); err != nil {
		return EventManagerView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to set event manager").Err()
	}
	return view, RunAfterCommit(ctx, after)
}

// AfterCommit is what must follow the commit of a change of the managers (the laboratory access of the moderators): it reaches
// outside the database, so it runs only once the change is saved. A nil one has nothing to do.
type AfterCommit func(ctx context.Context) error

// RunAfterCommit runs the follow-up of a saved change, if there is one.
func RunAfterCommit(ctx context.Context, after AfterCommit) error {
	if after == nil {
		return nil
	}
	return after(ctx)
}

// SetEventManagerIn is SetEventManager inside a transaction the caller owns: the check and the write are one, the caller saves, and
// the follow-up it gets back runs after the commit. The staff page uses it, so a role of the old model is made under the lock of the
// event staff and with the rules of the page, in the same transaction.
func (u *EventUseCase) SetEventManagerIn(ctx context.Context, txRepo IRepository, eventID uuid.UUID, in SetEventManagerInput) (EventManagerView, AfterCommit, error) {
	role := eventManagerModel.Role(in.Role)
	if role == eventManagerModel.RoleOwner {
		return EventManagerView{}, nil, eventManagerModel.ErrEventManagerOwnerProtected.Err()
	}
	membership, err := eventManagerModel.New(eventID, in.UserID, role, time.Now())
	if err != nil {
		return EventManagerView{}, nil, err
	}
	if err = u.rejectApprovedParticipant(ctx, eventID, in.UserID); err != nil {
		return EventManagerView{}, nil, err
	}
	if role == eventManagerModel.RoleViewer {
		if err = u.rejectRedundantViewer(ctx, in.UserID); err != nil {
			return EventManagerView{}, nil, err
		}
	}
	txCtx := context.WithValue(ctx, unitRepoKey{}, txRepo)
	managers := eventManagerRepo.New(txRepo)
	// The same lock the approval of a participant takes: a person approved at the same moment is not made staff too.
	// The first check above runs without it and only saves the work; this one decides.
	if err = managers.LockUser(txCtx, eventID, in.UserID); err != nil {
		return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the person").Err()
	}
	if current, getErr := participantRepo.New(txRepo).Get(txCtx, eventID, in.UserID); getErr == nil && current.Status == participantModel.StatusApproved {
		return EventManagerView{}, nil, eventManagerModel.ErrEventManagerIsParticipant.Err()
	} else if getErr != nil && !repositoryTools.IsObjectNotFoundError(getErr) {
		return EventManagerView{}, nil, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event participant").Err()
	}
	old, err := managers.Get(txCtx, eventID, in.UserID)
	if err != nil && !errors.Is(err, eventManagerModel.ErrEventManagerNotFound.Err()) && !repositoryTools.IsObjectNotFoundError(err) {
		return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event manager").Err()
	}
	if err == nil {
		if old.Role == eventManagerModel.RoleOwner {
			return EventManagerView{}, nil, eventManagerModel.ErrEventManagerOwnerProtected.Err()
		}
		if old.Role == role {
			return EventManagerView{UserID: old.UserID, Role: int16(old.Role), CreatedAt: old.CreatedAt}, nil, nil
		}
	}
	demoted := err == nil && old.Role == eventManagerModel.RoleManager && role == eventManagerModel.RoleViewer
	e, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventManagerView{}, nil, eventModel.ErrEventNotFound.Err()
		}
		return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event for manager signal").Err()
	}
	value, err := managers.Upsert(txCtx, membership)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventManagerView{}, nil, eventManagerModel.ErrEventManagerOwnerProtected.Err()
		}
		return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to set event manager").Err()
	}
	roleCode, roleName := "moderator", usertext.RoleModerator
	if role == eventManagerModel.RoleViewer {
		roleCode, roleName = "observer", usertext.RoleObserver
	}
	publisher := u.signalPublishers(txRepo)
	if publisher == nil {
		return EventManagerView{}, nil, model.ErrPlatform.WithMessage("Event signal publisher is not configured").Err()
	}
	// The same person told the same thing within the hour is not told again (a grant, a removal and a grant again is one notice).
	told, err := txRepo.HasRecentStaffNotice(txCtx, postgres.HasRecentStaffNoticeParams{WindowSeconds: signalModel.EventManagerNoticeWindow.Seconds(),
		EventID: e.ID, UserID: value.UserID, ManagerRole: roleCode})
	if err != nil {
		return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the earlier notices").Err()
	}
	if !told {
		if err = publisher.Publish(txCtx, signalModel.TypeEventManagerAssigned, &signalModel.EventManagerPayload{
			ScopeEventID: e.ID, SubjectUserID: value.UserID, EventTag: e.Tag, EventName: e.Name,
			ManagerRole: roleCode, RoleName: roleName,
		}); err != nil {
			return EventManagerView{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to publish event manager signal").Err()
		}
	}
	if err = u.journalStaffSet(txCtx, eventID, in.UserID, old, old.UserID != uuid.Nil, role); err != nil {
		return EventManagerView{}, nil, err
	}
	// What the commit must not lose is written in this transaction: the request to derive the moderators' lab access again, and the
	// VPN client of a person who stopped being a moderator (the pass of the lab access does both, whatever happens to this process).
	if err = u.withTx(txRepo).enqueueModeratorsChange(txCtx, eventID, in.UserID, demoted); err != nil {
		return EventManagerView{}, nil, err
	}
	view := EventManagerView{UserID: value.UserID, Role: int16(value.Role), CreatedAt: value.CreatedAt}
	return view, u.dropPendingAfterCommit(eventID, in.UserID), nil
}

// dropPendingAfterCommit does at once what the pass of the lab access would do later: the drop of the VPN client of the person of
// this change. Only theirs, so the request never waits for the drops of others that fail. A promptness, not a guarantee.
func (u *EventUseCase) dropPendingAfterCommit(eventID, userID uuid.UUID) AfterCommit {
	return func(ctx context.Context) error {
		return u.dropLabClients(ctx, func(r postgres.EventLabClientDrop) bool { return r.EventID == eventID && r.UserID == userID })
	}
}

// enqueueModeratorsChange writes, in the transaction of a change of the managers, what has to follow it outside the database: the
// derivation of the moderators' lab access again, and (for a person who left the moderators) the drop of their VPN client.
func (u *EventUseCase) enqueueModeratorsChange(txCtx context.Context, eventID, userID uuid.UUID, dropClient bool) error {
	if dropClient {
		if err := u.repo.InsertLabClientDrop(txCtx, postgres.InsertLabClientDropParams{EventID: eventID, UserID: userID}); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to record the lab client to drop").Err()
		}
		// The stored config goes in the same transaction: it needs no agent, and whoever joins a team later must not be handed the
		// config of the moderators group.
		if _, err := u.repo.DeleteUserVPNConfig(txCtx, postgres.DeleteUserVPNConfigParams{UserID: userID, Scope: string(vpnModel.ScopeEvent),
			ScopeRef: uuid.NullUUID{UUID: eventID, Valid: true}}); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to delete the VPN config of a former moderator").Err()
		}
	}
	return u.requestModeratorsLabAccess(txCtx, eventID)
}

// labClientDropTTL is how long a drop that keeps failing is retried: the agent may be gone for good. The access policy already
// revokes the person, so giving up leaves only an unused client behind.
const labClientDropTTL = 7 * 24 * time.Hour

// DropPendingLabClients removes the VPN clients of people who left the moderators and are not moderators now. A drop that fails stays
// for the next pass, at most for labClientDropTTL.
func (u *EventUseCase) DropPendingLabClients(ctx context.Context) error {
	return u.dropLabClients(ctx, func(postgres.EventLabClientDrop) bool { return true })
}

// dropLabClients does the wanted drops. It reads every page, so drops that fail do not hold back the ones behind them.
func (u *EventUseCase) dropLabClients(ctx context.Context, wanted func(postgres.EventLabClientDrop) bool) error {
	var errs []error
	for after := int64(0); ; {
		rows, err := u.repo.ListLabClientDrops(ctx, after)
		if err != nil {
			return errors.Join(append(errs, model.ErrPlatform.WithError(err).WithMessage("Failed to list the lab clients to drop").Err())...)
		}
		if len(rows) == 0 {
			return errors.Join(errs...)
		}
		for _, r := range rows {
			after = r.ID
			if !wanted(r) {
				continue
			}
			if err = u.dropLabClient(ctx, r); err != nil {
				if time.Since(r.CreatedAt) < labClientDropTTL {
					errs = append(errs, err)
					continue
				}
				log.Warn().Err(err).Stringer("event_id", r.EventID).Msg("lab client: the drop is given up, the client stays unused")
			}
			if err = u.repo.DeleteLabClientDrop(ctx, r.ID); err != nil {
				errs = append(errs, err)
			}
		}
	}
}

// dropLabClient does one drop; nil means there is nothing left to do for it.
func (u *EventUseCase) dropLabClient(ctx context.Context, r postgres.EventLabClientDrop) error {
	// A person made a moderator again meanwhile keeps the client (an observer has none).
	if m, err := u.managers.Get(ctx, r.EventID, r.UserID); err == nil && m.Role != eventManagerModel.RoleViewer {
		return nil
	}
	team, err := u.stands.GetModeratorsTeam(ctx, r.EventID)
	if err != nil {
		return nil
	}
	// A late drop of a person who is a participant by now: the stored config of this event is theirs, only the client in the
	// moderators group goes.
	if err = u.rejectApprovedParticipant(ctx, r.EventID, r.UserID); errors.Is(err, eventManagerModel.ErrEventManagerIsParticipant.Err()) {
		return u.dropAgentLabClient(ctx, r.EventID, team.ID, r.UserID)
	} else if err != nil {
		return err
	}
	return u.tryDropMemberLabClient(ctx, r.EventID, team.ID, r.UserID)
}

// dropModeratorLabClient removes the lab VPN client of a person who is no
// longer a moderator, like RemoveEventManager does.
func (u *EventUseCase) dropModeratorLabClient(ctx context.Context, eventID, userID uuid.UUID) {
	if team, err := u.stands.GetModeratorsTeam(ctx, eventID); err == nil {
		u.dropMemberLabClient(ctx, eventID, team.ID, userID)
	}
}

// rejectApprovedParticipant refuses to make an approved participant a manager
// or moderator of the same event: the participant and moderator VPN configs
// share one storage key, so the person would get both groups' access.
func (u *EventUseCase) rejectApprovedParticipant(ctx context.Context, eventID, userID uuid.UUID) error {
	if u.participants == nil {
		return nil
	}
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status == participantModel.StatusApproved {
		return eventManagerModel.ErrEventManagerIsParticipant.Err()
	}
	return nil
}

// rejectRedundantViewer refuses the viewer role for platform staff with
// events.read: they already read every event, so the assignment adds nothing.
func (u *EventUseCase) rejectRedundantViewer(ctx context.Context, userID uuid.UUID) error {
	if u.userProfiles == nil {
		return nil
	}
	user, err := u.userProfiles.GetUserByID(ctx, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event manager user").Err()
	}
	if rbac.Role(user.Role).HasPermission(rbac.PermEventsRead) {
		return eventManagerModel.ErrEventManagerViewerRedundant.Err()
	}
	return nil
}

func (u *EventUseCase) RemoveEventManager(ctx context.Context, eventID, userID uuid.UUID) error {
	membership, err := u.managers.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventManagerModel.ErrEventManagerNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event manager").Err()
	}
	if membership.Role == eventManagerModel.RoleOwner {
		return eventManagerModel.ErrEventManagerOwnerProtected.Err()
	}
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		return tx.deleteManagerRow(txCtx, eventID, userID, membership.Role)
	}); err != nil {
		return err
	}
	return u.dropPendingAfterCommit(eventID, userID)(ctx)
}

// deleteManagerRow removes the row of a moderator or an observer and writes the entry of the log, in the transaction of the context.
func (u *EventUseCase) deleteManagerRow(txCtx context.Context, eventID, userID uuid.UUID, role eventManagerModel.Role) error {
	affected, deleteErr := u.managers.DeleteNonOwner(txCtx, eventID, userID)
	if deleteErr != nil {
		return model.ErrPlatform.WithError(deleteErr).WithMessage("Failed to remove event manager").Err()
	}
	if affected == 0 {
		return eventManagerModel.ErrEventManagerNotFound.Err()
	}
	if err := u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionStaffRemoved,
		ObjectType: eventJournalModel.ObjectStaff, ObjectID: userID,
		Before: eventJournalModel.Facts{"role": staffRoleName(role)}}); err != nil {
		return err
	}
	return u.enqueueModeratorsChange(txCtx, eventID, userID, true)
}

// RemoveEventManagerIn is RemoveEventManager inside a transaction the caller owns; the follow-up runs after the caller's commit.
func (u *EventUseCase) RemoveEventManagerIn(ctx context.Context, txRepo IRepository, eventID, userID uuid.UUID) (AfterCommit, error) {
	tx := u.withTx(txRepo)
	txCtx := context.WithValue(ctx, unitRepoKey{}, txRepo)
	membership, err := tx.managers.Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventManagerModel.ErrEventManagerNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event manager").Err()
	}
	if membership.Role == eventManagerModel.RoleOwner {
		return nil, eventManagerModel.ErrEventManagerOwnerProtected.Err()
	}
	if err = tx.deleteManagerRow(txCtx, eventID, userID, membership.Role); err != nil {
		return nil, err
	}
	return u.dropPendingAfterCommit(eventID, userID), nil
}

// requestModeratorsLabAccess re-derives the moderators team VPN clients after
// a manager change; a no-op while the event has no moderators team.
func (u *EventUseCase) requestModeratorsLabAccess(ctx context.Context, eventID uuid.UUID) error {
	if !u.supportsLabAccessPolicy() {
		return nil
	}
	if err := u.labAccessSyncs.RequestModerators(ctx, eventID, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to request moderators laboratory access sync").Err()
	}
	return nil
}

// staffRoleName is the role of a staff member as the log keeps it.
func staffRoleName(r eventManagerModel.Role) string {
	switch r {
	case eventManagerModel.RoleOwner:
		return "owner"
	case eventManagerModel.RoleManager:
		return "moderator"
	case eventManagerModel.RoleViewer:
		return "observer"
	}
	return "none"
}

// journalStaffSet logs a grant or a change of a staff role; staff are named by id only.
func (u *EventUseCase) journalStaffSet(ctx context.Context, eventID, userID uuid.UUID, previous eventManagerModel.EventManager, had bool, role eventManagerModel.Role) error {
	before := eventJournalModel.Facts{"role": "none"}
	if had {
		before["role"] = staffRoleName(previous.Role)
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionStaffSet,
		ObjectType: eventJournalModel.ObjectStaff, ObjectID: userID, Before: before,
		After: eventJournalModel.Facts{"role": staffRoleName(role)}})
}
