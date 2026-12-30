package access

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// journalPage is how many entries of the journal of the grants one answer holds.
const (
	journalPage    = 50
	journalMaxPage = 100
)

// PersonGrant is one role in force a person holds: their own, or through a group.
type PersonGrant struct {
	ID         uuid.UUID
	EventID    *uuid.UUID
	ModuleID   *uuid.UUID
	ObjectName string
	Role       string
	RoleName   string
	ExpiresAt  *time.Time
	GrantedAt  time.Time
	GroupID    *uuid.UUID
	GroupName  string
}

// PersonAccessGrants is every role a person holds, for who may see roles.
func (u *Roles) PersonAccessGrants(ctx context.Context, userID uuid.UUID) ([]PersonGrant, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return nil, err
	}
	if err = u.require(ctx, u.repo, actor, rights.RolesView, rights.All()); err != nil {
		return nil, err
	}
	rows, err := u.repo.ListPersonAccessGrants(ctx, userID)
	if err != nil {
		return nil, platformErr(err, "Failed to read the roles of the person")
	}
	out := make([]PersonGrant, 0, len(rows))
	for _, r := range rows {
		g := PersonGrant{ID: r.ID, EventID: ptr(r.EventID), ModuleID: ptr(r.ModuleID), ObjectName: r.ObjectName, Role: r.RoleKey,
			RoleName: r.RoleName, GrantedAt: r.GrantedAt, GroupName: r.GroupName}
		if r.ExpiresAt.Valid {
			g.ExpiresAt = &r.ExpiresAt.Time
		}
		if r.SubjectType == subjectGroup {
			group := r.SubjectID
			g.GroupID = &group
		}
		out = append(out, g)
	}
	return out, nil
}

// JournalFilter narrows the journal of the grants: any of the values of a filter, empty does not narrow. Events and
// modules are one filter (the object). Before is the last entry of the page before.
type JournalFilter struct {
	EventIDs, ModuleIDs, PersonIDs []uuid.UUID
	Before                         int64
	Roles                          []string
	// PageSize is how many entries a page holds: 1 to 100, journalPage without one.
	PageSize int
}

// JournalEntry is one change of a grant. Names of people and the reason, a free text, are empty for who holds no right
// to personal data.
type JournalEntry struct {
	ID          int64
	At          time.Time
	ActorID     *uuid.UUID
	ActorName   string
	Action      string
	Scope       string
	EventID     *uuid.UUID
	ModuleID    *uuid.UUID
	ObjectName  string
	SubjectType string
	SubjectID   *uuid.UUID
	SubjectName string
	// SubjectEmail is the address an invitation was sent to, for who may read personal data.
	SubjectEmail string
	// ObjectDeleted reports that the event or module of the change is gone, so there is no name and nothing to open.
	ObjectDeleted bool
	GroupID       *uuid.UUID
	GroupName     string
	// AddedRights and RemovedRights are what a change of a role did to its rights.
	AddedRights   []string
	RemovedRights []string
	Role          string
	RoleName      string
	Reason        string
}

// Journal is a page of the changes of the grants, newest first; more reports that an older page follows.
type Journal struct {
	Entries []JournalEntry
	More    bool
}

// AccessJournal reads the journal of the grants.
func (u *Roles) AccessJournal(ctx context.Context, f JournalFilter) (Journal, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return Journal{}, err
	}
	if err = u.require(ctx, u.repo, actor, rights.AuditView, rights.All()); err != nil {
		return Journal{}, err
	}
	personal, err := u.checker(u.repo).Check(ctx, actor, rights.UsersPersonal, rights.All())
	if err != nil {
		return Journal{}, platformErr(err, "Failed to read your rights")
	}
	size := f.PageSize
	if size <= 0 || size > journalMaxPage {
		size = journalPage
	}
	rows, err := u.repo.ListAccessJournal(ctx, postgres.ListAccessJournalParams{BeforeID: f.Before, RoleKeys: f.Roles, EventIds: f.EventIDs,
		ModuleIds: f.ModuleIDs, PersonIds: f.PersonIDs, LimitVal: int32(size + 1)}) //nolint:gosec // at most journalMaxPage+1
	if err != nil {
		return Journal{}, platformErr(err, "Failed to read the journal of the roles")
	}
	out := Journal{Entries: []JournalEntry{}, More: len(rows) > size}
	for i, r := range rows {
		if i == size {
			break
		}
		e := JournalEntry{ID: r.ID, At: r.At, ActorID: ptr(r.ActorID), Action: r.Action, Scope: r.ScopeType, EventID: ptr(r.EventID),
			ModuleID: ptr(r.ModuleID), ObjectName: r.ObjectName, SubjectType: r.SubjectType, SubjectID: ptr(r.SubjectID),
			GroupID: ptr(r.GroupID), GroupName: r.GroupName, Role: r.RoleKey, RoleName: r.RoleName,
			AddedRights: r.AddedRights, RemovedRights: r.RemovedRights, ObjectDeleted: r.ObjectDeleted}
		if personal {
			e.ActorName, e.SubjectName, e.SubjectEmail, e.Reason = r.ActorName, r.SubjectName, r.InvitedEmail, r.Reason
			// An invited person has no account to take a name from: the address names them.
			if e.SubjectName == "" {
				e.SubjectName = r.InvitedEmail
			}
		}
		out.Entries = append(out.Entries, e)
	}
	return out, nil
}

// objectNames are the names of the events and modules, by id.
func (u *Roles) objectNames(ctx context.Context, events, modules []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if len(events)+len(modules) == 0 {
		return out, nil
	}
	rows, err := u.repo.ListAccessObjectNames(ctx, postgres.ListAccessObjectNamesParams{EventIds: events, ModuleIds: modules})
	if err != nil {
		return nil, platformErr(err, "Failed to read the names of the objects")
	}
	for _, r := range rows {
		out[r.ID] = r.Name
	}
	return out, nil
}
