package access

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

const (
	subjectUser  = "user"
	subjectGroup = "group"
)

func secondFactorNeeded() error { return secondFactorModel.ErrSecondFactorNeeded.Err() }

// GrantAccessRole is a role given to a person or a group on an object.
type Grant struct {
	ID           uuid.UUID
	SubjectType  string
	SubjectID    uuid.UUID
	SubjectName  string
	SubjectEmail string
	Role         string
	GrantedBy    *uuid.UUID
	GrantedAt    time.Time
	ExpiresAt    *time.Time
	Reason       string
	GrantedByName string
	// On a module. MayShare: «May give access» stands beside this editor grant. CanChange, CanRemove, CanShare: what the
	// caller may do with the row.
	MayShare, CanChange, CanRemove, CanShare bool
	// AttachedEvents, on a module: in how many events the module is connected by this person or a member of this group.
	AttachedEvents int
}

// GrantInput is a grant to make.
type GrantInput struct {
	SubjectType string
	SubjectID   uuid.UUID
	// Email names a person by their exact address instead of SubjectID.
	Email     string
	Role      string
	ExpiresAt *time.Time
	Reason    string
	// MayShare, with «Editor» on a catalog module: the person or group may give access too. The author alone.
	MayShare bool
}

// The rights of the three kinds of object: to see who holds what, to give and to take back.
func grantRights(o Object) (view, give, take rights.Right) {
	switch {
	case o.ModuleID != uuid.Nil:
		return rights.ModuleAccessGrant, rights.ModuleAccessGrant, rights.ModuleAccessGrant
	case o.EventID != uuid.Nil:
		return rights.EventStaffView, rights.EventStaffGrant, rights.EventStaffRevoke
	}
	return rights.RolesView, rights.RolesGrant, rights.RolesGrant
}

// ListAccessGrants lists who holds which role on the object.
func (u *Roles) ListAccessGrants(ctx context.Context, o Object) ([]Grant, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return nil, err
	}
	on, err := u.target(ctx, u.repo, o)
	if err != nil {
		return nil, err
	}
	view, give, _ := grantRights(o)
	// The list of a module is read by who gives access to it and, without any control, by who edits it.
	if err = u.require(ctx, u.repo, actor, view, on); err != nil {
		if o.ModuleID == uuid.Nil || on.EventID() != uuid.Nil || u.require(ctx, u.repo, actor, rights.ModuleEdit, on) != nil {
			return nil, err
		}
	}
	// Addresses and the reasons, a free text, are personal data, as on the staff page: for who gives roles here or
	// holds the right to personal data.
	personal, err := u.mayReadAddresses(ctx, actor, give, on)
	if err != nil {
		return nil, err
	}
	// On a catalog module addresses are for who gives access to it; reading the list shows names only, whoever reads.
	if o.ModuleID != uuid.Nil && on.EventID() == uuid.Nil {
		g, _, standingErr := moduleStanding(ctx, u.repo, actor, o.ModuleID)
		if standingErr != nil {
			return nil, standingErr
		}
		personal = personal && g != nil
	}
	rows, err := u.repo.ListAccessGrantsOn(ctx, postgres.ListAccessGrantsOnParams{EventID: nullable(o.EventID), ModuleID: nullable(o.ModuleID)})
	if err != nil {
		return nil, platformErr(err, "Failed to list the grants")
	}
	attached, err := u.attachedEvents(ctx, o)
	if err != nil {
		return nil, err
	}
	controls, err := u.grantControls(ctx, actor, o, on, rows)
	if err != nil {
		return nil, err
	}
	out := make([]Grant, 0, len(rows))
	for _, r := range rows {
		// «May give access» is told on the editor row, not as a row of its own.
		if o.ModuleID != uuid.Nil && r.RoleKey == rights.RoleModuleShare {
			continue
		}
		g := Grant{ID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: r.SubjectName, SubjectEmail: r.SubjectEmail,
			Role: r.RoleKey, GrantedBy: ptr(r.GrantedBy), GrantedByName: r.GrantedByName, GrantedAt: r.GrantedAt, Reason: r.Reason, AttachedEvents: attached[r.ID]}
		if o.ModuleID != uuid.Nil {
			g.CanChange, g.CanRemove, g.CanShare = controls(r)
			g.MayShare = r.RoleKey == rights.RoleModuleEditor && slices.ContainsFunc(rows, func(other postgres.ListAccessGrantsOnRow) bool {
				return other.RoleKey == rights.RoleModuleShare && sameSubject(other, r.SubjectType, r.SubjectID)
			})
		}
		if r.ExpiresAt.Valid {
			g.ExpiresAt = &r.ExpiresAt.Time
		}
		if !personal {
			g.SubjectEmail, g.Reason = "", ""
			// A person without a name is listed under the address.
			if r.SubjectType == subjectUser && strings.Contains(g.SubjectName, "@") {
				g.SubjectName = ""
			}
			if strings.Contains(g.GrantedByName, "@") {
				g.GrantedByName = ""
			}
		}
		out = append(out, g)
	}
	return out, nil
}

// A right that sleeps for the lack of a second factor shows nothing more, and does not refuse the list itself.
func (u *Roles) mayReadAddresses(ctx context.Context, actor uuid.UUID, give rights.Right, on rights.Object) (bool, error) {
	checker := u.checker(u.repo)
	here, err := checker.Access(ctx, actor, on)
	if err != nil {
		return false, platformErr(err, "Failed to read your rights")
	}
	if here.Active.Has(give) {
		return true, nil
	}
	everywhere, err := checker.Access(ctx, actor, rights.All())
	if err != nil {
		return false, platformErr(err, "Failed to read your rights")
	}
	return everywhere.Active.Has(rights.UsersPersonal), nil
}

// roleFits says whether the role can be given on the object. The owner of an event changes by replacing them, and the
// owner of a module is named by the platform.
func roleFits(role Role, o Object) error {
	fits := false
	switch {
	case role.Key == rights.RoleEventOwner || role.Key == rights.RoleModuleOwner || role.Key == rights.RoleModuleShare:
	// «May give access» is never given by itself: it goes with the editor grant of one module.
	case o.ModuleID != uuid.Nil:
		fits = moduleDialogRole(role.Key)
	case o.EventID != uuid.Nil:
		fits = role.Kind == rights.KindEvent && (role.EventID == nil || *role.EventID == o.EventID)
	default:
		fits = role.EventID == nil
	}
	if !fits {
		return accessRoleModel.ErrRoleNotForObject.Err()
	}
	return nil
}

// moduleDialogRole says whether the author of a module gives this role. Grants of other module roles that exist stay
// valid; they are shown and can be taken back, no more.
func moduleDialogRole(key string) bool {
	return key == rights.RoleModuleUses || key == rights.RoleModuleReads || key == rights.RoleModuleEditor
}

// setElsewhere: the moderator and the observer of an event are given and taken on the staff page of the event, which also
// keeps their laboratory access and the rule that staff never take part.
func setElsewhere(subjectType string, o Object, roleKey string) bool {
	return subjectType == subjectUser && o.EventID != uuid.Nil && o.ModuleID == uuid.Nil &&
		(roleKey == rights.RoleEventModerator || roleKey == rights.RoleEventObserver)
}

// ownRights refuses a change of the caller's own rights: a grant to them or to a group they are in.
func (u *Roles) ownRights(ctx context.Context, repo Repository, actor uuid.UUID, subjectType string, subjectID uuid.UUID) error {
	if subjectType == subjectUser {
		if subjectID == actor {
			return accessRoleModel.ErrOwnRights.Err()
		}
		return nil
	}
	member, err := repo.IsAccessGroupMember(ctx, postgres.IsAccessGroupMemberParams{GroupID: subjectID, UserID: actor})
	if err != nil {
		return platformErr(err, "Failed to check the membership")
	}
	if member {
		return accessRoleModel.ErrOwnRights.Err()
	}
	return nil
}

// subject checks that the person or group is there, and that nobody of them takes part in the event of the grant: the
// staff of an event do not compete in it.
func (u *Roles) subject(ctx context.Context, repo Repository, o Object, subjectType string, id uuid.UUID) error {
	switch subjectType {
	case subjectUser:
		if _, err := repo.AccessActiveUser(ctx, id); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return accessRoleModel.ErrSubjectNotFound.Err()
			}
			return platformErr(err, "Failed to read the person")
		}
		if o.EventID == uuid.Nil {
			return nil
		}
		if err := repo.LockEventUserAccess(ctx, postgres.LockEventUserAccessParams{EventID: o.EventID, UserID: id}); err != nil {
			return platformErr(err, "Failed to lock the person at the event")
		}
		participant, err := repo.IsApprovedParticipant(ctx, postgres.IsApprovedParticipantParams{EventID: o.EventID, UserID: id})
		if err != nil {
			return platformErr(err, "Failed to check the participation")
		}
		if participant {
			return accessRoleModel.ErrParticipantConflict.Err()
		}
		return nil
	case subjectGroup:
		// The group is locked and live already (lockGroup).
		if o.EventID == uuid.Nil {
			return nil
		}
		participants, err := LockMembersAtEvent(ctx, repo, id, o.EventID)
		if err != nil {
			return err
		}
		if len(participants) > 0 {
			return accessRoleModel.ErrParticipantConflict.Err()
		}
		return nil
	}
	return accessRoleModel.ErrSubjectNotFound.Err()
}

// KeepFullAccess runs a change that may take full access away and refuses it when nobody would be left with it. The
// caller holds the transaction of the change.
func KeepFullAccess(ctx context.Context, repo interface {
	LockFullAccess(context.Context) error
	PermanentFullAccessExists(context.Context) (bool, error)
}, change func() error) error {
	if err := repo.LockFullAccess(ctx); err != nil {
		return platformErr(err, "Failed to lock full access")
	}
	before, err := repo.PermanentFullAccessExists(ctx)
	if err != nil {
		return platformErr(err, "Failed to check full access")
	}
	if err = change(); err != nil {
		return err
	}
	after, err := repo.PermanentFullAccessExists(ctx)
	if err != nil {
		return platformErr(err, "Failed to check full access")
	}
	if before && !after {
		return accessRoleModel.ErrLastFullAccess.Err()
	}
	return nil
}

// Shortens reports whether giving a grant again with the new end takes part of it away: the end becomes earlier, or a
// grant with no end gets one. A nil end means none.
func Shortens(stored pgtype.Timestamptz, next *time.Time) bool {
	if next == nil {
		return false
	}
	return !stored.Valid || next.Truncate(time.Microsecond).Before(stored.Time)
}

// storedEnd reads the end of the grant the new one would replace; found says whether there is one.
func storedEnd(ctx context.Context, repo Repository, o Object, subjectType string, subjectID uuid.UUID, role string) (end pgtype.Timestamptz, found bool, err error) {
	switch {
	case o.ModuleID != uuid.Nil:
		end, err = repo.FindModuleGrantEnd(ctx, postgres.FindModuleGrantEndParams{ModuleID: o.ModuleID, SubjectType: subjectType, SubjectID: subjectID, RoleKey: role})
	case o.EventID != uuid.Nil:
		end, err = repo.FindEventGrantEnd(ctx, postgres.FindEventGrantEndParams{EventID: o.EventID, SubjectType: subjectType, SubjectID: subjectID, RoleKey: role})
	default:
		end, err = repo.FindPlatformGrantEnd(ctx, postgres.FindPlatformGrantEndParams{SubjectType: subjectType, SubjectID: subjectID, RoleKey: role})
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return end, false, nil
	}
	if err != nil {
		return end, false, platformErr(err, "Failed to read the grant")
	}
	return end, true, nil
}

// endText writes an end for the journal.
func endText(end pgtype.Timestamptz) string {
	if !end.Valid {
		return "none"
	}
	return end.Time.UTC().Format(time.RFC3339)
}

// LockMembersAtEvent serialises a grant to a group at an event with the approval of each member as a participant (in
// the order of the member ids), and returns the members who already take part. The caller holds the group lock.
func LockMembersAtEvent(ctx context.Context, repo interface {
	ListAccessGroupMembers(context.Context, uuid.UUID) ([]postgres.ListAccessGroupMembersRow, error)
	LockEventUserAccess(context.Context, postgres.LockEventUserAccessParams) error
	ListGroupMemberParticipants(context.Context, postgres.ListGroupMemberParticipantsParams) ([]uuid.UUID, error)
}, groupID, eventID uuid.UUID) ([]uuid.UUID, error) {
	members, err := repo.ListAccessGroupMembers(ctx, groupID)
	if err != nil {
		return nil, platformErr(err, "Failed to list the members of the group")
	}
	ids := make([]uuid.UUID, len(members))
	for i, m := range members {
		ids[i] = m.UserID
	}
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	for _, id := range ids {
		if err = repo.LockEventUserAccess(ctx, postgres.LockEventUserAccessParams{EventID: eventID, UserID: id}); err != nil {
			return nil, platformErr(err, "Failed to lock the person at the event")
		}
	}
	participants, err := repo.ListGroupMemberParticipants(ctx, postgres.ListGroupMemberParticipantsParams{GroupID: groupID, EventID: eventID})
	if err != nil {
		return nil, platformErr(err, "Failed to check the participation")
	}
	return participants, nil
}

// lockGroup locks the group for the transaction, so its members and its archiving stay as they are read.
// requireGroupsHandler answers as for a group that is not there to a caller without the right to handle groups.
func (u *Roles) requireGroupsHandler(ctx context.Context, repo Repository, actor uuid.UUID) error {
	held, err := u.checker(repo).Access(ctx, actor, rights.All())
	if err != nil {
		return err
	}
	switch {
	case held.Active.Has(rights.GroupsManage):
		return nil
	case held.Inactive.Has(rights.GroupsManage):
		return secondFactorNeeded()
	}
	return accessRoleModel.ErrSubjectNotFound.Err()
}

// accountByEmail is the account in use of the exact address; a role is given to nobody else by address.
func accountByEmail(ctx context.Context, repo Repository, in GrantInput) (uuid.UUID, error) {
	noAccount := accessRoleModel.ErrNoAccountForEmail.WithPublicContext("field", "Email").Err()
	if in.SubjectType != subjectUser {
		return uuid.Nil, noAccount
	}
	account, err := repo.AccessUserByEmail(ctx, userModel.NormalizeEmail(in.Email))
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, noAccount
	}
	if err != nil {
		return uuid.Nil, platformErr(err, "Failed to look the address up")
	}
	if account.Status != string(userModel.UserStatusActive) {
		return uuid.Nil, noAccount
	}
	return account.ID, nil
}

func lockGroup(ctx context.Context, repo Repository, id uuid.UUID) error {
	group, err := repo.LockAccessGroup(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && group.ArchivedAt.Valid {
		return accessRoleModel.ErrSubjectNotFound.Err()
	}
	if err != nil {
		return platformErr(err, "Failed to lock the group")
	}
	return nil
}

func (u *Roles) logGrant(ctx context.Context, repo Repository, actor uuid.UUID, action string, o Object, subjectType string, subjectID uuid.UUID, role, reason string) error {
	if err := repo.InsertAccessLog(ctx, postgres.InsertAccessLogParams{ActorID: actor, Action: action, ScopeType: o.scopeType(),
		EventID: nullable(o.EventID), ModuleID: nullable(o.ModuleID), SubjectType: subjectType, SubjectID: nullable(subjectID),
		RoleKey: role, Reason: reason}); err != nil {
		return platformErr(err, "Failed to journal the change")
	}
	return nil
}

// Grant gives a role to a person or a group on the object; an existing grant of the role gets the new end.
func (u *Roles) GrantAccessRole(ctx context.Context, o Object, in GrantInput) (uuid.UUID, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(in.Reason) > maxReason {
		in.Reason = string([]rune(in.Reason)[:maxReason])
	}
	if in.ExpiresAt != nil && !in.ExpiresAt.After(u.now()) {
		return uuid.Nil, accessRoleModel.ErrExpiryInvalid.Err()
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer func() { _ = unit.Restore() }()
	on, err := u.target(txCtx, repo, o)
	if err != nil {
		return uuid.Nil, err
	}
	_, give, _ := grantRights(o)
	if err = u.require(txCtx, repo, actor, give, on); err != nil {
		return uuid.Nil, err
	}
	g, err := u.requireGiver(txCtx, repo, actor, o)
	if err != nil {
		return uuid.Nil, err
	}
	role, err := u.loadRole(txCtx, repo, in.Role)
	if err != nil {
		return uuid.Nil, err
	}
	if in.Email != "" {
		if in.SubjectID, err = accountByEmail(txCtx, repo, in); err != nil {
			return uuid.Nil, err
		}
	}
	if err = roleFits(role, o); err != nil {
		return uuid.Nil, err
	}
	if in.SubjectType == subjectGroup {
		// Names of groups can name customers: who does not handle groups learns nothing about them, not even that one exists.
		if err = u.requireGroupsHandler(txCtx, repo, actor); err != nil {
			return uuid.Nil, err
		}
		// Before the membership is read, so nobody joins the group between the checks and the grant.
		if err = lockGroup(txCtx, repo, in.SubjectID); err != nil {
			return uuid.Nil, err
		}
	}
	if err = u.ownRights(txCtx, repo, actor, in.SubjectType, in.SubjectID); err != nil {
		return uuid.Nil, err
	}
	if err = u.requireHolds(txCtx, repo, actor, role.held(), on); err != nil {
		return uuid.Nil, err
	}
	if setElsewhere(in.SubjectType, o, role.Key) {
		return uuid.Nil, accessRoleModel.ErrRoleSetElsewhere.Err()
	}
	if err = u.subject(txCtx, repo, o, in.SubjectType, in.SubjectID); err != nil {
		return uuid.Nil, err
	}
	if err = confirmModuleGrant(txCtx, o, role); err != nil {
		return uuid.Nil, err
	}
	var expires pgtype.Timestamptz
	if in.ExpiresAt != nil {
		expires = pgtype.Timestamptz{Time: *in.ExpiresAt, Valid: true}
	}
	var rows []postgres.ListAccessGrantsOnRow
	if o.ModuleID != uuid.Nil {
		if rows, err = repo.ListAccessGrantsOn(txCtx, postgres.ListAccessGrantsOnParams{ModuleID: nullable(o.ModuleID)}); err != nil {
			return uuid.Nil, platformErr(err, "Failed to read the grants")
		}
	}
	if err = g.may(rows, in.SubjectType, in.SubjectID, role.Key); err != nil {
		return uuid.Nil, err
	}
	if err = g.within(expires); err != nil {
		return uuid.Nil, err
	}
	if in.MayShare {
		if g == nil || !g.author {
			return uuid.Nil, accessRoleModel.ErrNotAllowed.Err()
		}
		if role.Key != rights.RoleModuleEditor {
			return uuid.Nil, accessRoleModel.ErrRoleNotForObject.Err()
		}
	}
	var id uuid.UUID
	action, reason := "grant", in.Reason
	err = KeepFullAccess(txCtx, repo, func() (changeErr error) {
		// Read under the lock of the change. An earlier end takes part of the grant away, which needs the right to take.
		stored, found, readErr := storedEnd(txCtx, repo, o, in.SubjectType, in.SubjectID, role.Key)
		if readErr != nil {
			return readErr
		}
		if found && (stored.Valid != expires.Valid || !stored.Time.Equal(expires.Time.Truncate(time.Microsecond))) {
			if Shortens(stored, in.ExpiresAt) {
				_, _, take := grantRights(o)
				if requireErr := u.require(txCtx, repo, actor, take, on); requireErr != nil {
					return requireErr
				}
			}
			action = "update"
			reason = strings.TrimSpace("end: " + endText(stored) + " -> " + endText(expires) + "; " + in.Reason)
			reason = strings.TrimSuffix(reason, ";")
		}
		switch {
		case o.ModuleID != uuid.Nil:
			id, changeErr = repo.UpsertModuleGrant(txCtx, postgres.UpsertModuleGrantParams{ModuleID: o.ModuleID, SubjectType: in.SubjectType,
				SubjectID: in.SubjectID, RoleKey: role.Key, GrantedBy: actor, ExpiresAt: expires, Reason: in.Reason})
		case o.EventID != uuid.Nil:
			id, changeErr = repo.UpsertEventGrant(txCtx, postgres.UpsertEventGrantParams{EventID: o.EventID, SubjectType: in.SubjectType,
				SubjectID: in.SubjectID, RoleKey: role.Key, GrantedBy: actor, ExpiresAt: expires, Reason: in.Reason})
		default:
			id, changeErr = repo.UpsertPlatformGrant(txCtx, postgres.UpsertPlatformGrantParams{SubjectType: in.SubjectType,
				SubjectID: in.SubjectID, RoleKey: role.Key, GrantedBy: actor, ExpiresAt: expires, Reason: in.Reason})
		}
		if changeErr != nil {
			return platformErr(changeErr, "Failed to store the grant")
		}
		return nil
	})
	if err != nil {
		return uuid.Nil, err
	}
	if err = u.logGrant(txCtx, repo, actor, action, o, in.SubjectType, in.SubjectID, role.Key, reason); err != nil {
		return uuid.Nil, err
	}
	if o.ModuleID != uuid.Nil && role.Key == rights.RoleModuleEditor {
		var want *bool
		if in.MayShare {
			want = &in.MayShare
		}
		if err = u.syncShare(txCtx, repo, actor, o, rows, in.SubjectType, in.SubjectID, want, true, expires); err != nil {
			return uuid.Nil, err
		}
	}
	if err = unit.Save(); err != nil {
		return uuid.Nil, platformErr(err, "Failed to save the grant")
	}
	return id, nil
}

func (u *Roles) remove(ctx context.Context, repo Repository, o Object, id uuid.UUID) error {
	return KeepFullAccess(ctx, repo, func() (err error) {
		switch {
		case o.ModuleID != uuid.Nil:
			err = repo.DeleteModuleGrant(ctx, id)
		case o.EventID != uuid.Nil:
			err = repo.DeleteEventGrant(ctx, id)
		default:
			err = repo.DeletePlatformGrant(ctx, id)
		}
		if err != nil {
			return platformErr(err, "Failed to remove the grant")
		}
		return nil
	})
}

// RevokeAccessGrant takes a role back from a person or a group.
func (u *Roles) RevokeAccessGrant(ctx context.Context, o Object, id uuid.UUID) error {
	actor, err := actorID(ctx)
	if err != nil {
		return err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	on, err := u.target(txCtx, repo, o)
	if err != nil {
		return err
	}
	_, _, take := grantRights(o)
	if err = u.require(txCtx, repo, actor, take, on); err != nil {
		return err
	}
	g, err := u.requireGiver(txCtx, repo, actor, o)
	if err != nil {
		return err
	}
	rows, err := repo.ListAccessGrantsOn(txCtx, postgres.ListAccessGrantsOnParams{EventID: nullable(o.EventID), ModuleID: nullable(o.ModuleID)})
	if err != nil {
		return platformErr(err, "Failed to read the grant")
	}
	i := slices.IndexFunc(rows, func(r postgres.ListAccessGrantsOnRow) bool { return r.ID == id })
	if i < 0 {
		return accessRoleModel.ErrGrantNotFound.Err()
	}
	grant := rows[i]
	role, err := u.loadRole(txCtx, repo, grant.RoleKey)
	if err != nil {
		return err
	}
	if role.Key == rights.RoleEventOwner || role.Key == rights.RoleModuleOwner {
		return accessRoleModel.ErrRoleNotForObject.Err()
	}
	if err = u.ownRights(txCtx, repo, actor, grant.SubjectType, grant.SubjectID); err != nil {
		return err
	}
	if err = g.may(rows, grant.SubjectType, grant.SubjectID, role.Key); err != nil {
		return err
	}
	if err = u.requireHolds(txCtx, repo, actor, role.held(), on); err != nil {
		return err
	}
	if setElsewhere(grant.SubjectType, o, role.Key) {
		return accessRoleModel.ErrRoleSetElsewhere.Err()
	}
	if err = confirmModuleGrant(txCtx, o, role); err != nil {
		return err
	}
	if err = u.remove(txCtx, repo, o, id); err != nil {
		return err
	}
	if err = u.logGrant(txCtx, repo, actor, "revoke", o, grant.SubjectType, grant.SubjectID, role.Key, ""); err != nil {
		return err
	}
	if o.ModuleID != uuid.Nil && role.Key == rights.RoleModuleEditor {
		if err = u.syncShare(txCtx, repo, actor, o, rows, grant.SubjectType, grant.SubjectID, nil, false, grant.ExpiresAt); err != nil {
			return err
		}
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the change")
	}
	return nil
}

// Held is what a person holds on one object: the rights that act and those that wait for a second factor.
type Held struct {
	// Name is the name of the event or the module; empty for what is held on everything.
	Name     string
	Active   []rights.Right
	Inactive []rights.Right
}

// MyRights is everything the caller holds, and the grants they may give up.
type Mine struct {
	All     Held
	Events  map[uuid.UUID]Held
	Modules map[uuid.UUID]Held
	Own     []OwnGrant
}

// OwnGrant is a role given to the caller themself.
type OwnGrant struct {
	ID       uuid.UUID
	Role     string
	EventID  *uuid.UUID
	ModuleID *uuid.UUID
}

func heldOn(name string, a rights.Access) Held {
	out := held(a)
	out.Name = name
	return out
}

func held(a rights.Access) Held { return Held{Active: a.Active.List(), Inactive: a.Inactive.List()} }

// Mine returns what the caller holds.
func (u *Roles) MyRights(ctx context.Context) (Mine, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return Mine{}, err
	}
	checker := u.checker(u.repo)
	all, err := checker.Access(ctx, actor, rights.All())
	if err != nil {
		return Mine{}, platformErr(err, "Failed to read your rights")
	}
	out := Mine{All: held(all), Events: map[uuid.UUID]Held{}, Modules: map[uuid.UUID]Held{}}
	own, err := u.repo.ListOwnAccessGrants(ctx, actor)
	if err != nil {
		return Mine{}, platformErr(err, "Failed to read your roles")
	}
	for _, g := range own {
		out.Own = append(out.Own, OwnGrant{ID: g.ID, Role: g.RoleKey, EventID: ptr(g.EventID), ModuleID: ptr(g.ModuleID)})
	}
	events, modules, err := u.objects(ctx, actor)
	if err != nil {
		return Mine{}, err
	}
	named, err := u.objectNames(ctx, events, modules)
	if err != nil {
		return Mine{}, err
	}
	for _, id := range events {
		a, err := checker.Access(ctx, actor, rights.Event(id))
		if err != nil {
			return Mine{}, platformErr(err, "Failed to read your rights")
		}
		out.Events[id] = heldOn(named[id], a)
	}
	for _, id := range modules {
		owner, err := rightsRepo.New(u.repo).ModuleOwner(ctx, id)
		if err != nil {
			return Mine{}, platformErr(err, "Failed to read the owner of the module")
		}
		a, err := checker.Access(ctx, actor, rights.Module(id, owner))
		if err != nil {
			return Mine{}, platformErr(err, "Failed to read your rights")
		}
		out.Modules[id] = heldOn(named[id], a)
	}
	return out, nil
}

// objects are the events and modules the caller has a grant on, their own or through a group.
func (u *Roles) objects(ctx context.Context, actor uuid.UUID) (events, modules []uuid.UUID, err error) {
	g, err := rightsRepo.New(u.repo).Grants(ctx, actor)
	if err != nil {
		return nil, nil, platformErr(err, "Failed to read your roles")
	}
	for id := range g.Events {
		events = append(events, id)
	}
	for id := range g.Modules {
		modules = append(modules, id)
	}
	return events, modules, nil
}
