// Package eventStaff is the staff page of an event (access-control spec §6.4, N6 to N8 at one event): who holds a role at
// the event, until when, personally or through a group, and the invitations of addresses that are not here yet.
//
// The rules live here, not in the route gate, because they depend on the body and on the person:
//   - a role is given and taken away only by someone who holds every right of it at the event (the delegation rule), and
//     the staff right of the change;
//   - nobody changes their own roles here;
//   - the owner moves only by the transfer of ownership, so no row of the owner is changed here;
//   - an approved participant of the event cannot become staff (the rule exists, error 73912);
//   - a row that comes through a group is changed in the group.
//
// The three roles of the old model (owner, moderator, observer) also live in event_managers; the moderator and the
// observer are given through it (the mirror trigger writes the grant) and have no end date. Every other role is a grant
// of its own. What a role allows is the set of rights it holds in the database.
package eventStaff

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net/mail"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventJournalRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/signalOutboxRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	eventStaffModel "github.com/cybericebox/platform/backend/internal/model/eventStaff"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	signalUseCase "github.com/cybericebox/platform/backend/internal/useCase/signal"
	"github.com/cybericebox/platform/backend/pkg/email"
)

const (
	// InvitationValidity is how long an invitation waits for its address to sign in.
	InvitationValidity = 14 * 24 * time.Hour
	maxReasonLength    = 500
	// DefaultMaxOpenInvitations is how many invitations may wait in one event: the route writes to any address.
	DefaultMaxOpenInvitations = 100
	// DefaultInvitationPause is how long the same address waits for a second letter in one event.
	DefaultInvitationPause = 2 * time.Minute
	// DefaultAddressLetters is how many letters one address gets in 24 hours over all events, whoever invites.
	DefaultAddressLetters = 5
	// DefaultEventLetters is how many letters one event writes in an hour, withdrawn invitations included.
	DefaultEventLetters = 50
	// NoticeWindow is how long the notice "you became staff" is not repeated for the same person, event and role.
	NoticeWindow = signalModel.EventManagerNoticeWindow
)

// Repository is what the use case reads and writes: a part of the sqlc queries. A transaction hands out the same
// interface bound to the transaction.
type Repository interface {
	ListEventStaffGrants(ctx context.Context, eventID uuid.UUID) ([]postgres.ListEventStaffGrantsRow, error)
	GetEventStaffGrant(ctx context.Context, arg postgres.GetEventStaffGrantParams) (postgres.GetEventStaffGrantRow, error)
	InsertUserEventGrant(ctx context.Context, arg postgres.InsertUserEventGrantParams) (postgres.InsertUserEventGrantRow, error)
	UpdateEventStaffGrantExpiry(ctx context.Context, arg postgres.UpdateEventStaffGrantExpiryParams) (int64, error)
	DeleteEventStaffGrant(ctx context.Context, arg postgres.DeleteEventStaffGrantParams) (postgres.DeleteEventStaffGrantRow, error)
	HasLiveUserEventRole(ctx context.Context, arg postgres.HasLiveUserEventRoleParams) (bool, error)
	EventHasLiveJury(ctx context.Context, eventID uuid.UUID) (bool, error)
	LockEventStaff(ctx context.Context, eventID uuid.UUID) error
	LockEventUserAccess(ctx context.Context, arg postgres.LockEventUserAccessParams) error
	GetAccessRole(ctx context.Context, key string) (postgres.GetAccessRoleRow, error)
	IsActiveAccount(ctx context.Context, id uuid.UUID) (bool, error)
	AccessUserByID(ctx context.Context, id uuid.UUID) (postgres.AccessUserByIDRow, error)
	HasRecentStaffNotice(ctx context.Context, arg postgres.HasRecentStaffNoticeParams) (bool, error)
	GetStaffEvent(ctx context.Context, id uuid.UUID) (postgres.GetStaffEventRow, error)
	AccessUserByEmail(ctx context.Context, email string) (postgres.AccessUserByEmailRow, error)
	GetUserByID(ctx context.Context, id uuid.UUID) (postgres.User, error)
	IsApprovedParticipant(ctx context.Context, arg postgres.IsApprovedParticipantParams) (bool, error)
	UpsertStaffInvitation(ctx context.Context, arg postgres.UpsertStaffInvitationParams) (uuid.UUID, error)
	ListOpenStaffInvitations(ctx context.Context, eventID uuid.UUID) ([]postgres.ListOpenStaffInvitationsRow, error)
	GetStaffInvitation(ctx context.Context, arg postgres.GetStaffInvitationParams) (postgres.GetStaffInvitationRow, error)
	UpdateStaffInvitationExpiry(ctx context.Context, arg postgres.UpdateStaffInvitationExpiryParams) (int64, error)
	MarkStaffInvitationMailed(ctx context.Context, id uuid.UUID) error
	StaffInvitationLimits(ctx context.Context, arg postgres.StaffInvitationLimitsParams) (postgres.StaffInvitationLimitsRow, error)
	InsertStaffLetterAttempt(ctx context.Context, arg postgres.InsertStaffLetterAttemptParams) error
	LockStaffAddress(ctx context.Context, email string) error
	CloseStaffInvitation(ctx context.Context, arg postgres.CloseStaffInvitationParams) (int64, error)
	ListClaimableStaffInvitations(ctx context.Context, userID uuid.UUID) ([]postgres.ListClaimableStaffInvitationsRow, error)
	InsertAccessGroupLog(ctx context.Context, arg postgres.InsertAccessGroupLogParams) error
	// The head of the event.
	GetEventHeadID(ctx context.Context, eventID uuid.UUID) (uuid.UUID, error)
	CloseHeadInvitations(ctx context.Context, eventID uuid.UUID) ([]uuid.UUID, error)
	ReassignStaffInvitations(ctx context.Context, arg postgres.ReassignStaffInvitationsParams) (int64, error)
	SetStaffInvitationHead(ctx context.Context, arg postgres.SetStaffInvitationHeadParams) error
	GetStaffInvitationHead(ctx context.Context, id uuid.UUID) (string, error)
	// The event journal and the signal outbox are written in the transaction of the change.
	CreateEventJournalEntry(context.Context, postgres.CreateEventJournalEntryParams) error
	ListEventJournal(context.Context, postgres.ListEventJournalParams) ([]postgres.ListEventJournalRow, error)
	ListEventJournalOldestFirst(context.Context, postgres.ListEventJournalOldestFirstParams) ([]postgres.ListEventJournalOldestFirstRow, error)
	CountEventJournal(context.Context, postgres.CountEventJournalParams) (int64, error)
	ListEventJournalActors(context.Context, uuid.UUID) ([]postgres.ListEventJournalActorsRow, error)
	SearchEventJournalNames(context.Context, postgres.SearchEventJournalNamesParams) ([]uuid.UUID, error)
	ListEventJournalLabels(context.Context, postgres.ListEventJournalLabelsParams) ([]postgres.ListEventJournalLabelsRow, error)
	CreateSignalOutbox(ctx context.Context, arg postgres.CreateSignalOutboxParams) (postgres.SignalOutbox, error)
}

// UnitOfWorker opens a transaction over the repository.
type UnitOfWorker = postgres.IUnitOfWorker[Repository]

// OldRoles is the model that still decides while AUTHZ_MODE is gate: event_managers, with the moderators' lab access, the
// signal and the log entry that belong to it. The mirror trigger turns its rows into grants.
type OldRoles interface {
	// SetModerator makes a person the moderator (or the observer) of the event, in the transaction of the caller (repo is bound to
	// it): the checks of the staff page and the write are one transaction. The follow-up it returns reaches outside the database and
	// runs after the caller's commit.
	SetModerator(ctx context.Context, repo Repository, eventID, userID uuid.UUID, observer bool) (after func(context.Context) error, err error)
	// SetHead makes the person the one owner of the event, in the transaction of the caller, and returns the former owners.
	SetHead(ctx context.Context, repo Repository, eventID, userID uuid.UUID) (previous []uuid.UUID, after func(context.Context) error, err error)
	// RemoveManager removes the moderator or the observer, in the transaction of the caller.
	RemoveManager(ctx context.Context, repo Repository, eventID, userID uuid.UUID) (after func(context.Context) error, err error)
}

func runAfter(ctx context.Context, after func(context.Context) error) error {
	if after == nil {
		return nil
	}
	return after(ctx)
}

// Mailer sends one message as the event (the event mail).
type Mailer interface {
	Deliver(ctx context.Context, eventID *uuid.UUID, msg email.Message) error
}

// Dependencies of the use case. Mail may be nil (an invitation is stored and listed, and no letter goes out).
type Dependencies struct {
	Repo        Repository
	UoW         UnitOfWorker
	Rights      *rights.Checker
	Old         OldRoles
	Mail        Mailer
	EventDomain string
	Now         func() time.Time
	// MaxOpenInvitations caps the invitations that wait in one event (0: DefaultMaxOpenInvitations).
	MaxOpenInvitations int
	// InvitationPause is how long the same address waits for a second letter in one event (0: DefaultInvitationPause; negative: none).
	InvitationPause time.Duration
	// AddressLetters caps the attempts at one address in 24 hours over all events (0: DefaultAddressLetters; negative: none).
	AddressLetters int
	// EventLetters caps the attempts of one event in an hour (0: DefaultEventLetters; negative: none).
	EventLetters int
}

// Staff serves the staff page.
type Staff struct {
	repo        Repository
	uow         UnitOfWorker
	rights      *rights.Checker
	old         OldRoles
	mail        Mailer
	eventDomain string
	now         func() time.Time
	maxOpen     int
	pause       time.Duration
	addressCap  int
	eventCap    int
}

// New builds the use case.
func New(d Dependencies) *Staff {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	maxOpen, pause := d.MaxOpenInvitations, d.InvitationPause
	if maxOpen <= 0 {
		maxOpen = DefaultMaxOpenInvitations
	}
	if pause == 0 {
		pause = DefaultInvitationPause
	}
	addressCap, eventCap := d.AddressLetters, d.EventLetters
	if addressCap == 0 {
		addressCap = DefaultAddressLetters
	}
	if eventCap == 0 {
		eventCap = DefaultEventLetters
	}
	return &Staff{repo: d.Repo, uow: d.UoW, rights: d.Rights, old: d.Old, mail: d.Mail, eventDomain: d.EventDomain, now: now, maxOpen: maxOpen, pause: pause,
		addressCap: addressCap, eventCap: eventCap}
}

// The kinds of a row.
const (
	KindPerson     = "person"
	KindGroup      = "group"
	KindInvitation = "invitation"
)

// Effect says whether a role already acts. Every role does: the rights of the roles decide everywhere. The field stays
// in the answer of the page until the screen stops reading it.
const EffectNow = "now"

// Item is one row of the page.
type Item struct {
	ID        uuid.UUID
	Kind      string
	UserID    *uuid.UUID
	Email     string
	FirstName string
	LastName  string
	GroupID   *uuid.UUID
	GroupName string
	Role      string
	// Until is the end of the grant; nil: no end. For an invitation it is the end the grant will have.
	Until      *time.Time
	GrantedBy  *uuid.UUID
	GrantedAt  time.Time
	Expired    bool
	Pending    bool // an invitation: the address has not signed in yet
	Mailed     bool // an invitation: the letter went out
	ValidUntil *time.Time
	Effect     string
	// Removable and ChangeUntil are what the caller may do with the row, by the shape of the row only; the rules of the
	// caller's own keys are checked when they act.
	Removable   bool
	ChangeUntil bool
	Self        bool
}

// OfferedRole is a role the event can give, and whether this caller may give it now.
type OfferedRole struct {
	Role      string
	Grantable bool
	Effect    string
}

// List is the staff page.
type List struct {
	// Mode is "keys": the rights decide. It stays until the screen stops reading it.
	Mode string
	// JuryDecides: the event has a live jury.
	JuryDecides bool
	// CanChange: the caller may give roles at this event.
	CanChange bool
	// CanTransferHead: the caller may pass the role of the head on.
	CanTransferHead bool
	// NeedsSecondFactor: the caller holds the right to give roles, and it waits for a second factor.
	NeedsSecondFactor bool
	Roles             []OfferedRole
	Items             []Item
}

// subject is the person who acts.
type subject struct{ UserID uuid.UUID }

func caller(ctx context.Context) (subject, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return subject{}, model.ErrPlatform.WithMessage("no session on the request").Err()
	}
	return subject{UserID: claims.UserID}, nil
}

func platformErr(err error, msg string) error {
	return model.ErrPlatform.WithError(err).WithMessage(msg).Err()
}

func nullID(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: true} }

func idPtr(n uuid.NullUUID) *uuid.UUID {
	if !n.Valid {
		return nil
	}
	id := n.UUID
	return &id
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func tstz(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

// oldModel reports whether a role is one of the old model that event_managers still holds, and whether it is the observer.
func oldModel(role string) (observer, ok bool) {
	switch role {
	case rights.RoleEventModerator:
		return false, true
	case rights.RoleEventObserver:
		return true, true
	}
	return false, false
}

// offered lists the roles an event can give: the ready roles of an event, without the owner.
func offered() []string {
	var out []string
	for _, r := range rights.ReadyRoles() {
		if r.Kind == rights.KindEvent && r.Key != rights.RoleEventOwner {
			out = append(out, r.Key)
		}
	}
	return out
}

// givable reports whether a role can be given at the event: a ready role of an event or one composed for this event,
// and not the owner, who changes by being replaced.
func (u *Staff) givable(ctx context.Context, repo Repository, eventID uuid.UUID, key string) (bool, error) {
	if key == rights.RoleEventOwner {
		return false, nil
	}
	role, err := repo.GetAccessRole(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, platformErr(err, "Failed to read the role")
	}
	return rights.Kind(role.Kind) == rights.KindEvent && (!role.EventID.Valid || role.EventID.UUID == eventID), nil
}

// roleTitle is how a letter names a role: the ready ones in their own words, a composed one by its name.
func (u *Staff) roleTitle(ctx context.Context, repo Repository, key string) string {
	if title := usertext.StaffRoleInstrumental(key); title != key {
		return title
	}
	role, err := repo.GetAccessRole(ctx, key)
	if err != nil {
		return key
	}
	return role.Name
}

// mayGive is the delegation rule for giving or taking away a role: every right of the role is held at the event.
func (u *Staff) mayGive(ctx context.Context, repo Repository, actor uuid.UUID, name string, eventID uuid.UUID) error {
	role, err := repo.GetAccessRole(ctx, name)
	if errors.Is(err, pgx.ErrNoRows) {
		return eventStaffModel.ErrRoleNotOffered.Err()
	}
	if err != nil {
		return platformErr(err, "Failed to read the role")
	}
	ok, err := u.rights.Covers(ctx, actor, rights.RoleSet(role.Builtin, role.Rights), rights.Event(eventID))
	if err != nil {
		return err
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// holds reports whether the person may use the right at the event now.
func (u *Staff) holds(ctx context.Context, actor, eventID uuid.UUID, right rights.Right) (bool, error) {
	access, err := u.rights.Access(ctx, actor, rights.Event(eventID))
	if err != nil {
		return false, platformErr(err, "Failed to check the access")
	}
	return access.Active.Has(right), nil
}

// require refuses a person who may not use the right at the event; a right that waits for a second factor says so.
func (u *Staff) require(ctx context.Context, actor, eventID uuid.UUID, right rights.Right) error {
	ok, err := u.rights.Check(ctx, actor, right, rights.Event(eventID))
	if err != nil {
		return err
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// requireEvent reads the event or answers not found.
func (u *Staff) requireEvent(ctx context.Context, repo Repository, eventID uuid.UUID) (postgres.GetStaffEventRow, error) {
	e, err := repo.GetStaffEvent(ctx, eventID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return e, eventStaffModel.ErrEventNotFound.Err()
		}
		return e, platformErr(err, "Failed to get the event")
	}
	return e, nil
}

// Level is what a route of the staff page needs at the event.
type Level int

const (
	// LevelRead: event.staff.view.
	LevelRead Level = iota
	// LevelUpdate: event.staff.grant.
	LevelUpdate
	// LevelDelete: event.staff.revoke.
	LevelDelete
	// LevelTransfer: event.owner.replace.
	LevelTransfer
)

// RequireStaff refuses a caller who does not hold the right of the level at the event; a missing event is not found. The
// rules that depend on the body and on the row are checked by the change itself.
func (u *Staff) RequireStaff(ctx context.Context, eventID uuid.UUID, level Level) error {
	s, err := caller(ctx)
	if err != nil {
		return err
	}
	right := rights.EventStaffView
	switch level {
	case LevelTransfer:
		right = rights.EventOwnerReplace
	case LevelUpdate:
		right = rights.EventStaffGrant
	case LevelDelete:
		right = rights.EventStaffRevoke
	}
	return u.require(ctx, s.UserID, eventID, right)
}

// ListStaff is the page: the grants of the event, the invitations that wait, and what the caller may do.
func (u *Staff) ListStaff(ctx context.Context, eventID uuid.UUID) (List, error) {
	s, err := caller(ctx)
	if err != nil {
		return List{}, err
	}
	if err = u.require(ctx, s.UserID, eventID, rights.EventStaffView); err != nil {
		return List{}, err
	}
	if _, err = u.requireEvent(ctx, u.repo, eventID); err != nil {
		return List{}, err
	}
	grants, err := u.repo.ListEventStaffGrants(ctx, eventID)
	if err != nil {
		return List{}, platformErr(err, "Failed to list the staff")
	}
	invitations, err := u.repo.ListOpenStaffInvitations(ctx, eventID)
	if err != nil {
		return List{}, platformErr(err, "Failed to list the invitations")
	}
	jury, err := u.repo.EventHasLiveJury(ctx, eventID)
	if err != nil {
		return List{}, platformErr(err, "Failed to read the jury")
	}
	access, err := u.rights.Access(ctx, s.UserID, rights.Event(eventID))
	if err != nil {
		return List{}, platformErr(err, "Failed to check the access")
	}
	canChange := access.Active.Has(rights.EventStaffGrant)
	canAppoint, err := u.mayAppoint(ctx, s, eventID)
	if err != nil {
		return List{}, err
	}
	now := u.now()
	// Addresses are for those who may change the staff: the others read names and roles, and the invitations, which have no
	// name yet, are not listed to them (they are not staff yet).
	if !canChange {
		invitations = nil
	}
	out := List{Mode: "keys", JuryDecides: jury, CanChange: canChange, CanTransferHead: canAppoint, NeedsSecondFactor: access.Inactive.Has(rights.EventStaffGrant), Items: make([]Item, 0, len(grants)+len(invitations))}
	for _, g := range grants {
		role := g.RoleKey
		through := g.SubjectType == "group"
		it := Item{ID: g.ID, Role: role, GrantedBy: idPtr(g.GrantedBy), GrantedAt: g.GrantedAt, Until: timePtr(g.ExpiresAt),
			Effect: EffectNow, Self: !through && g.SubjectID == s.UserID}
		it.Expired = it.Until != nil && !now.Before(*it.Until)
		if through {
			it.Kind, it.GroupName = KindGroup, g.GroupName
			gid := g.SubjectID
			it.GroupID = &gid
		} else {
			it.Kind, it.FirstName, it.LastName = KindPerson, g.FirstName, g.LastName
			if canChange {
				it.Email = g.Email
			}
			uid := g.SubjectID
			it.UserID = &uid
			_, old := oldModel(role)
			it.Removable = role != rights.RoleEventOwner
			it.ChangeUntil = role != rights.RoleEventOwner && !old
		}
		out.Items = append(out.Items, it)
	}
	for _, i := range invitations {
		role := i.RoleKey
		_, old := oldModel(role)
		valid := i.ValidUntil
		it := Item{ID: i.ID, Kind: KindInvitation, Email: i.Email, Role: role, Until: timePtr(i.ExpiresAt), GrantedBy: idPtr(i.InvitedBy),
			GrantedAt: i.CreatedAt, Pending: true, Mailed: i.MailedAt.Valid, ValidUntil: &valid, Effect: EffectNow,
			Removable: true, ChangeUntil: !old}
		it.Expired = !now.Before(valid)
		// The invitation of a head has no end to change; those who appoint a head withdraw it.
		if role == rights.RoleEventOwner {
			it.Removable, it.ChangeUntil = canAppoint, false
		}
		out.Items = append(out.Items, it)
	}
	for _, r := range offered() {
		give := canChange && u.mayGive(ctx, u.repo, s.UserID, r, eventID) == nil
		out.Roles = append(out.Roles, OfferedRole{Role: r, Grantable: give, Effect: EffectNow})
	}
	return out, nil
}

func (u *Staff) journal(ctx context.Context, repo Repository, eventID uuid.UUID, actor uuid.UUID, action string, objectID uuid.UUID, before, after eventJournalModel.Facts) error {
	return u.appendJournal(ctx, repo, eventJournalModel.Entry{EventID: eventID, ActorID: actor, Action: action, ObjectType: eventJournalModel.ObjectStaff,
		ObjectID: objectID, Before: before, After: after})
}

func (u *Staff) appendJournal(ctx context.Context, repo Repository, e eventJournalModel.Entry) error {
	e.At = u.now().UTC()
	if id, err := uuid.NewV7(); err == nil {
		e.ID = id
	}
	if err := eventJournalRepo.New(repo).Append(ctx, e); err != nil {
		return platformErr(err, "Failed to write the event journal")
	}
	return nil
}

func (u *Staff) accessLog(ctx context.Context, repo Repository, actor, eventID uuid.UUID, action, subjectType string, subject uuid.UUID, role, reason string) error {
	err := repo.InsertAccessGroupLog(ctx, postgres.InsertAccessGroupLogParams{ActorID: nullID(actor), Action: action, ScopeType: string(authz.ScopeEvent),
		EventID: nullID(eventID), SubjectType: subjectType, SubjectID: nullID(subject), RoleKey: role, Reason: reason})
	if err != nil {
		return platformErr(err, "Failed to write the access journal")
	}
	return nil
}

// notify tells a person that they became staff of the event (the notice of the event manager signal).
func (u *Staff) notify(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, userID uuid.UUID, role string) error {
	// The same person told the same thing within the hour is not told again: a grant, a removal and a grant again is one notice.
	told, err := repo.HasRecentStaffNotice(ctx, postgres.HasRecentStaffNoticeParams{WindowSeconds: NoticeWindow.Seconds(), EventID: e.ID, UserID: userID,
		ManagerRole: strings.TrimPrefix(role, "event_")})
	if err != nil {
		return platformErr(err, "Failed to read the earlier notices")
	}
	if told {
		return nil
	}
	payload := &signalModel.EventManagerPayload{ScopeEventID: e.ID, SubjectUserID: userID, EventTag: e.Tag, EventName: e.Name,
		ManagerRole: strings.TrimPrefix(role, "event_"), RoleName: u.roleTitle(ctx, repo, role)}
	if err := signalUseCase.NewPublisher(signalOutboxRepo.New(repo), u.now).Publish(ctx, signalModel.TypeEventManagerAssigned, payload); err != nil {
		return platformErr(err, "Failed to publish the staff notice")
	}
	return nil
}

// checkSelf: nobody changes their own roles.
func (u *Staff) checkSelf(actor, target uuid.UUID) error {
	if actor == target {
		return eventStaffModel.ErrOwnAccess.Err()
	}
	return nil
}

func cleanEmail(raw string) (string, error) {
	addr := userModel.NormalizeEmail(raw)
	parsed, err := mail.ParseAddress(addr)
	if err != nil || parsed.Address != addr || len(addr) > 254 {
		return "", eventStaffModel.ErrEmailInvalid.Err()
	}
	return addr, nil
}

// GrantInput is a role to give: to the person with this address, who may or may not have an account yet.
type GrantInput struct {
	// Email or UserID names the person, never both.
	Email  string
	UserID uuid.UUID
	Role   string
	// Until is the end of the grant; nil: no end.
	Until *time.Time
}

// GrantResult is what the caller learns: what they typed. It does not say whether the address has an account.
type GrantResult struct {
	Email string
	Role  string
	Until *time.Time
}

// GrantStaff gives a role to the person with the address: at once when the address belongs to an account that can hold
// access, otherwise as an invitation that becomes the grant when this address signs in. The answer is the same.
func (u *Staff) GrantStaff(ctx context.Context, eventID uuid.UUID, in GrantInput) (GrantResult, error) {
	s, err := caller(ctx)
	if err != nil {
		return GrantResult{}, err
	}
	if givable, gErr := u.givable(ctx, u.repo, eventID, in.Role); gErr != nil {
		return GrantResult{}, gErr
	} else if !givable {
		return GrantResult{}, eventStaffModel.ErrRoleNotOffered.Err()
	}
	if in.Until != nil && !in.Until.After(u.now()) {
		return GrantResult{}, accessGroupModel.ErrExpiryInvalid.Err()
	}
	if _, old := oldModel(in.Role); old && in.Until != nil {
		return GrantResult{}, eventStaffModel.ErrUntilUnsupported.Err()
	}
	if err = u.authorize(ctx, u.repo, s.UserID, eventID, in.Role); err != nil {
		return GrantResult{}, err
	}
	addr, err := addressOf(ctx, u.repo, in.Email, in.UserID)
	if err != nil {
		return GrantResult{}, err
	}
	result := GrantResult{Email: addr, Role: in.Role, Until: in.Until}

	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return result, err
	}
	defer func() { _ = unit.Restore() }()
	if err = repo.LockEventStaff(txCtx, eventID); err != nil {
		return result, platformErr(err, "Failed to lock the staff of the event")
	}
	if err = u.authorize(txCtx, repo, s.UserID, eventID, in.Role); err != nil {
		return result, err
	}
	e, err := u.requireEvent(txCtx, repo, eventID)
	if err != nil {
		return result, err
	}
	// An account that can hold access gets the grant now; any other address (no account, not confirmed, blocked) gets an
	// invitation, so the answer is the same for all of them.
	target, found := uuid.Nil, false
	acc, accErr := repo.AccessUserByEmail(txCtx, addr)
	switch {
	case accErr == nil:
		// The rules about the person hold for an account of any status, and the refusal does not say what the status is.
		if err = u.personRule(txCtx, repo, eventID, s, acc.ID, in.Role); err != nil {
			return result, err
		}
		target, found = acc.ID, acc.Status == string(userModel.UserStatusActive)
	case !errors.Is(accErr, pgx.ErrNoRows):
		return result, platformErr(accErr, "Failed to look the address up")
	}
	if !found {
		return result, u.invite(txCtx, ctx, repo, unit, e, s.UserID, addr, in)
	}
	return result, u.grantTo(txCtx, ctx, repo, unit, e, s, eventID, target, in)
}

// grantTo gives a role to an account that can hold access, in the open transaction: the rules about the person, the participants,
// the old model or the grant of its own with its journal and its notice, and the commit. The route of the page (by address) and the
// old route (by account) end here, so there is one set of rules.
func (u *Staff) grantTo(txCtx, ctx context.Context, repo Repository, unit interface{ Save() error }, e postgres.GetStaffEventRow, s subject, eventID, target uuid.UUID, in GrantInput) error {
	err := u.checkSelf(s.UserID, target)
	if err != nil {
		return err
	}
	if err = repo.LockEventUserAccess(txCtx, postgres.LockEventUserAccessParams{EventID: eventID, UserID: target}); err != nil {
		return platformErr(err, "Failed to lock the person at the event")
	}
	if participant, perr := repo.IsApprovedParticipant(txCtx, postgres.IsApprovedParticipantParams{EventID: eventID, UserID: target}); perr != nil {
		return platformErr(perr, "Failed to check the participants")
	} else if participant {
		return accessGroupModel.ErrParticipantConflict.Err()
	}
	if observer, old := oldModel(in.Role); old {
		// The old model: event_managers decides and writes its own journal entry, signal and lab access. It writes in this
		// transaction, under the lock of the event staff and after the checks above; its follow-up runs after the commit.
		if u.old == nil {
			return model.ErrPlatform.WithMessage("The old staff model is not configured").Err()
		}
		after, oldErr := u.old.SetModerator(txCtx, repo, eventID, target, observer)
		if oldErr != nil {
			return oldErr
		}
		if err = unit.Save(); err != nil {
			return platformErr(err, "Failed to save the grant")
		}
		return runAfter(ctx, after)
	}
	existing, err := u.shortens(txCtx, repo, eventID, target, in)
	if err != nil {
		return err
	}
	if existing {
		if err := u.require(txCtx, s.UserID, eventID, rights.EventStaffRevoke); err != nil {
			return err
		}
	}
	row, err := repo.InsertUserEventGrant(txCtx, postgres.InsertUserEventGrantParams{EventID: eventID, UserID: target, RoleKey: in.Role,
		GrantedBy: nullID(s.UserID), ExpiresAt: tstz(in.Until), Reason: ""})
	if err != nil {
		return platformErr(err, "Failed to grant the role")
	}
	facts := eventJournalModel.Facts{"role": in.Role, "until": in.Until != nil}
	if in.Until != nil {
		facts["until_at"] = in.Until.UTC()
	}
	action := eventJournalModel.ActionStaffSet
	if !row.Inserted {
		action = eventJournalModel.ActionStaffUntilChanged
	}
	if err = u.journal(txCtx, repo, eventID, s.UserID, action, target, nil, facts); err != nil {
		return err
	}
	logAction := "grant"
	if !row.Inserted {
		logAction = "update"
	}
	if err = u.accessLog(txCtx, repo, s.UserID, eventID, logAction, "user", target, in.Role, ""); err != nil {
		return err
	}
	if row.Inserted && target != s.UserID {
		if err = u.notify(txCtx, repo, e, target, in.Role); err != nil {
			return err
		}
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the grant")
	}
	return nil
}

// SetManager is the old route PUT /managers/:userID: a moderator or an observer made from an account by its id. It runs the rules of the
// page (the staff key and the delegation, nobody changes their own roles, the owner is protected, a demotion needs the delete key, the
// lock of the event staff) and writes through the old model in the same transaction. There is no invitation on this route: an account
// that is not there, or cannot hold access, is "not found", and the answer does not say which.
func (u *Staff) SetManager(ctx context.Context, eventID, userID uuid.UUID, observer bool) error {
	s, err := caller(ctx)
	if err != nil {
		return err
	}
	name := rights.RoleEventModerator
	if observer {
		name = rights.RoleEventObserver
	}
	if err = u.authorize(ctx, u.repo, s.UserID, eventID, name); err != nil {
		return err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	if err = repo.LockEventStaff(txCtx, eventID); err != nil {
		return platformErr(err, "Failed to lock the staff of the event")
	}
	if err = u.authorize(txCtx, repo, s.UserID, eventID, name); err != nil {
		return err
	}
	e, err := u.requireEvent(txCtx, repo, eventID)
	if err != nil {
		return err
	}
	if err = u.personRule(txCtx, repo, eventID, s, userID, name); err != nil {
		return err
	}
	acc, err := repo.AccessUserByID(txCtx, userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return eventStaffModel.ErrStaffNotFound.Err()
		}
		return platformErr(err, "Failed to look the account up")
	}
	if acc.Status != string(userModel.UserStatusActive) {
		return eventStaffModel.ErrStaffNotFound.Err()
	}
	return u.grantTo(txCtx, ctx, repo, unit, e, s, eventID, userID, GrantInput{Role: name})
}

// RemoveManagerOf is the old route DELETE /managers/:userID: the moderator or the observer of an account, removed as the page
// removes a row (the same rules and the same transaction with the old model).
func (u *Staff) RemoveManagerOf(ctx context.Context, eventID, userID uuid.UUID) error {
	rows, err := u.repo.ListEventStaffGrants(ctx, eventID)
	if err != nil {
		return platformErr(err, "Failed to list the staff")
	}
	for _, g := range rows {
		if g.SubjectType != "user" || g.SubjectID != userID {
			continue
		}
		if g.RoleKey == rights.RoleEventOwner {
			return eventStaffModel.ErrOwnerProtected.Err()
		}
		if _, old := oldModel(g.RoleKey); old {
			return u.RemoveStaff(ctx, eventID, g.ID)
		}
	}
	return eventStaffModel.ErrStaffNotFound.Err()
}

// shortens reports whether the grant exists already with an end that the new one makes earlier (a removal in part).
func (u *Staff) shortens(ctx context.Context, repo Repository, eventID, target uuid.UUID, in GrantInput) (bool, error) {
	rows, err := repo.ListEventStaffGrants(ctx, eventID)
	if err != nil {
		return false, platformErr(err, "Failed to list the staff")
	}
	for _, g := range rows {
		if g.SubjectType != "user" || g.SubjectID != target || g.RoleKey != in.Role {
			continue
		}
		return shortensEnd(g.ExpiresAt, in.Until), nil
	}
	return false, nil
}

// shortensEnd reports whether the new end ends a grant earlier than the stored one (nil: never).
func shortensEnd(stored pgtype.Timestamptz, next *time.Time) bool {
	if next == nil {
		return false
	}
	if !stored.Valid {
		return true
	}
	return next.Before(stored.Time)
}

// personRule is the rule about who a role may be given to, whatever the status of their account and whether it is asked at the
// grant or at the claim of an invitation (then actor is the author): the owner is never given another role (the one exception
// is the owner giving themself the jury role), and a moderator made an observer loses rights, which needs the delete key.
func (u *Staff) personRule(ctx context.Context, repo Repository, eventID uuid.UUID, actor subject, target uuid.UUID, role string) error {
	owner, err := repo.HasLiveUserEventRole(ctx, postgres.HasLiveUserEventRoleParams{EventID: eventID, UserID: target, RoleKey: rights.RoleEventOwner})
	if err != nil {
		return platformErr(err, "Failed to read the owner")
	}
	if owner {
		return eventStaffModel.ErrOwnerProtected.Err()
	}
	if role == rights.RoleEventObserver {
		wasModerator, err := repo.HasLiveUserEventRole(ctx, postgres.HasLiveUserEventRoleParams{EventID: eventID, UserID: target, RoleKey: rights.RoleEventModerator})
		if err != nil {
			return platformErr(err, "Failed to read the moderator")
		}
		if wasModerator {
			if err := u.require(ctx, actor.UserID, eventID, rights.EventStaffRevoke); err != nil {
				return err
			}
		}
	}
	return nil
}

// authorize: the caller holds the right to give staff roles at the event and may give the role.
func (u *Staff) authorize(ctx context.Context, repo Repository, actor, eventID uuid.UUID, role string) error {
	if err := u.require(ctx, actor, eventID, rights.EventStaffGrant); err != nil {
		return err
	}
	return u.mayGive(ctx, repo, actor, role, eventID)
}

// invite stores the invitation of an address with no account that can hold access, and sends the letter after the commit.
func (u *Staff) invite(txCtx, ctx context.Context, repo Repository, unit interface{ Save() error }, e postgres.GetStaffEventRow, actor uuid.UUID, addr string, in GrantInput) error {
	if err := u.checkInvitationLimits(txCtx, repo, e.ID, addr, in.Role); err != nil {
		return err
	}
	id, err := repo.UpsertStaffInvitation(txCtx, postgres.UpsertStaffInvitationParams{EventID: e.ID, Email: addr, RoleKey: in.Role,
		ExpiresAt: tstz(in.Until), InvitedBy: nullID(actor), ValidUntil: u.now().Add(InvitationValidity)})
	if err != nil {
		return platformErr(err, "Failed to store the invitation")
	}
	// The attempt is stamped here, in the locked transaction, before the letter: nothing that happens to the invitation takes it back.
	if err = repo.InsertStaffLetterAttempt(txCtx, postgres.InsertStaffLetterAttemptParams{EventID: e.ID, Email: addr}); err != nil {
		return platformErr(err, "Failed to record the attempt")
	}
	facts := eventJournalModel.Facts{"role": in.Role, "until": in.Until != nil}
	if err = u.journal(txCtx, repo, e.ID, actor, eventJournalModel.ActionStaffInvited, id, nil, facts); err != nil {
		return err
	}
	if err = u.accessLog(txCtx, repo, actor, e.ID, "invite", "invitation", id, in.Role, ""); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the invitation")
	}
	u.sendInvitation(ctx, e, id, addr, in)
	return nil
}

// checkInvitationLimits refuses an invitation that would pass the cap of the invitations that wait in the event, or that would
// write to the same address again within the pause (whatever the role, and also after the first invitation was withdrawn).
func (u *Staff) checkInvitationLimits(ctx context.Context, repo Repository, eventID uuid.UUID, addr string, role string) error {
	// The attempts at one address are counted over all events: one writer at a time per address.
	if err := repo.LockStaffAddress(ctx, addr); err != nil {
		return platformErr(err, "Failed to lock the address")
	}
	l, err := repo.StaffInvitationLimits(ctx, postgres.StaffInvitationLimitsParams{EventID: eventID, Email: addr, RoleKey: role})
	if err != nil {
		return platformErr(err, "Failed to read the limits of the invitations")
	}
	if u.pause > 0 && l.LastAttempt.Year() > 1970 && u.now().Sub(l.LastAttempt) < u.pause {
		return eventStaffModel.ErrInvitationTooSoon.Err()
	}
	// The same answer as the pause: it does not say that another event wrote to this address.
	if u.addressCap > 0 && l.AddressAttempts >= int64(u.addressCap) {
		return eventStaffModel.ErrInvitationTooSoon.Err()
	}
	if u.eventCap > 0 && l.EventAttempts >= int64(u.eventCap) {
		return eventStaffModel.ErrTooManyInvitations.Err()
	}
	if !l.Renews && l.Waiting >= int64(u.maxOpen) {
		return eventStaffModel.ErrTooManyInvitations.Err()
	}
	return nil
}

// sendInvitation sends the letter of an invitation after it is committed. A failure is not an error of the request (the
// answer must not differ from the answer for an address with an account); the row stays listed as not mailed, and inviting
// again sends it again.
func (u *Staff) sendInvitation(ctx context.Context, e postgres.GetStaffEventRow, id uuid.UUID, addr string, in GrantInput) {
	if u.mail == nil || u.eventDomain == "" {
		return
	}
	until := ""
	if in.Until != nil {
		until = usertext.StaffUntil(*in.Until)
	}
	url := fmt.Sprintf("https://%s.%s/", e.Tag, u.eventDomain)
	role := u.roleTitle(ctx, u.repo, in.Role)
	msg := email.Message{To: addr, Subject: usertext.StaffInvitationSubject(e.Name),
		Text: usertext.StaffInvitationText(e.Name, role, until, url),
		HTML: usertext.StaffInvitationHTML(html.EscapeString(e.Name), html.EscapeString(role), html.EscapeString(until), html.EscapeString(url))}
	eventID := e.ID
	if err := u.mail.Deliver(ctx, &eventID, msg); err != nil {
		log.Warn().Err(err).Str("event_id", e.ID.String()).Msg("The staff invitation letter was not sent")
		return
	}
	if err := u.repo.MarkStaffInvitationMailed(ctx, id); err != nil {
		log.Warn().Err(err).Msg("Failed to record the staff invitation delivery")
	}
}

// target is one row of the staff found for a change.
type target struct {
	grant      *postgres.GetEventStaffGrantRow
	invitation *postgres.GetStaffInvitationRow
}

func (t target) role() string {
	if t.grant != nil {
		return t.grant.RoleKey
	}
	return t.invitation.RoleKey
}

// find reads one row of the event, locking it: a grant, otherwise an invitation. A row of another event is not found.
func (u *Staff) find(ctx context.Context, repo Repository, eventID, id uuid.UUID) (target, error) {
	g, err := repo.GetEventStaffGrant(ctx, postgres.GetEventStaffGrantParams{ID: id, EventID: eventID})
	if err == nil {
		return target{grant: &g}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return target{}, platformErr(err, "Failed to read the staff member")
	}
	inv, err := repo.GetStaffInvitation(ctx, postgres.GetStaffInvitationParams{ID: id, EventID: eventID})
	if err == nil && !inv.ClosedAt.Valid {
		return target{invitation: &inv}, nil
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return target{}, platformErr(err, "Failed to read the invitation")
	}
	return target{}, eventStaffModel.ErrStaffNotFound.Err()
}

// begin opens the transaction of a change of one row: the lock of the event staff, the caller as the database has them
// now, and the row.
func (u *Staff) begin(ctx context.Context, eventID, id uuid.UUID) (txCtx context.Context, repo Repository, unit interface {
	Save() error
	Restore() error
}, s subject, t target, err error) {
	s, err = caller(ctx)
	if err != nil {
		return
	}
	txCtx, repo, unit, err = u.uow.UnitOfWork(ctx)
	if err != nil {
		return
	}
	if err = repo.LockEventStaff(txCtx, eventID); err != nil {
		err = platformErr(err, "Failed to lock the staff of the event")
		return
	}
	t, err = u.find(txCtx, repo, eventID, id)
	return
}

// guard is what a change of an existing row needs: the grant is of a person (not of a group), is not the owner's, is not
// the caller's own, the caller holds the staff key (the delete key to remove or shorten) and
// may give the role.
func (u *Staff) guard(ctx context.Context, repo Repository, s subject, eventID uuid.UUID, t target, remove bool) error {
	role := t.role()
	if t.grant != nil && t.grant.SubjectType == "group" {
		return eventStaffModel.ErrThroughGroup.Err()
	}
	if role == rights.RoleEventOwner {
		// The head moves only by the transfer; the invitation of a head that waits is withdrawn by those who appoint one.
		if t.invitation == nil || !remove {
			return eventStaffModel.ErrOwnerProtected.Err()
		}
		return u.requireAppoint(ctx, s, eventID)
	}
	right := rights.EventStaffGrant
	if remove {
		right = rights.EventStaffRevoke
	}
	if err := u.require(ctx, s.UserID, eventID, right); err != nil {
		return err
	}
	if err := u.mayGive(ctx, repo, s.UserID, role, eventID); err != nil {
		return err
	}
	if t.grant != nil {
		return u.checkSelf(s.UserID, t.grant.SubjectID)
	}
	return nil
}

// ChangeUntil sets the end of a grant or of an invitation (nil: no end). Ending it earlier is a removal in part and needs
// the delete key too; the roles of the old model have no end date yet.
func (u *Staff) ChangeUntil(ctx context.Context, eventID, id uuid.UUID, until *time.Time) error {
	if until != nil && !until.After(u.now()) {
		return accessGroupModel.ErrExpiryInvalid.Err()
	}
	txCtx, repo, unit, s, t, err := u.begin(ctx, eventID, id)
	if unit != nil {
		defer func() { _ = unit.Restore() }()
	}
	if err != nil {
		return err
	}
	if _, old := oldModel(t.role()); old && t.grant != nil {
		if t.grant.SubjectType == "group" {
			return eventStaffModel.ErrThroughGroup.Err()
		}
		return eventStaffModel.ErrUntilUnsupported.Err()
	}
	if _, old := oldModel(t.role()); old {
		return eventStaffModel.ErrUntilUnsupported.Err()
	}
	err = u.guard(txCtx, repo, s, eventID, t, false)
	if err != nil {
		return err
	}
	var stored pgtype.Timestamptz
	if t.grant != nil {
		stored = t.grant.ExpiresAt
	} else {
		stored = t.invitation.ExpiresAt
	}
	if shortensEnd(stored, until) {
		if err := u.require(txCtx, s.UserID, eventID, rights.EventStaffRevoke); err != nil {
			return err
		}
	}
	before := eventJournalModel.Facts{"role": t.role(), "until": stored.Valid}
	after := eventJournalModel.Facts{"role": t.role(), "until": until != nil}
	if until != nil {
		after["until_at"] = until.UTC()
	}
	var object uuid.UUID
	if t.grant != nil {
		if _, err = repo.UpdateEventStaffGrantExpiry(txCtx, postgres.UpdateEventStaffGrantExpiryParams{ExpiresAt: tstz(until), ID: id, EventID: eventID}); err != nil {
			return platformErr(err, "Failed to change the end of the grant")
		}
		object = t.grant.SubjectID
		err = u.accessLog(txCtx, repo, s.UserID, eventID, "update", "user", object, t.role(), "")
	} else {
		if _, err = repo.UpdateStaffInvitationExpiry(txCtx, postgres.UpdateStaffInvitationExpiryParams{ExpiresAt: tstz(until), ID: id, EventID: eventID}); err != nil {
			return platformErr(err, "Failed to change the end of the invitation")
		}
		object = id
		err = u.accessLog(txCtx, repo, s.UserID, eventID, "update", "invitation", object, t.role(), "")
	}
	if err != nil {
		return err
	}
	if err = u.journal(txCtx, repo, eventID, s.UserID, eventJournalModel.ActionStaffUntilChanged, object, before, after); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the change")
	}
	return nil
}

// RemoveStaff takes a role away from a person, or withdraws an invitation. A moderator or an observer goes through the old
// model; a grant of a group is taken away in the group; the owner is never removed here.
func (u *Staff) RemoveStaff(ctx context.Context, eventID, id uuid.UUID) error {
	txCtx, repo, unit, s, t, err := u.begin(ctx, eventID, id)
	if unit != nil {
		defer func() { _ = unit.Restore() }()
	}
	if err != nil {
		return err
	}
	err = u.guard(txCtx, repo, s, eventID, t, true)
	if err != nil {
		return err
	}
	role := t.role()
	if t.invitation != nil {
		if _, err = repo.CloseStaffInvitation(txCtx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "withdrawn", Valid: true}, ID: id}); err != nil {
			return platformErr(err, "Failed to withdraw the invitation")
		}
		if err = u.accessLog(txCtx, repo, s.UserID, eventID, "invite.withdraw", "invitation", id, role, ""); err != nil {
			return err
		}
		if err = u.journal(txCtx, repo, eventID, s.UserID, eventJournalModel.ActionStaffInvitationWithdrawn, id, eventJournalModel.Facts{"role": role}, nil); err != nil {
			return err
		}
		return u.save(unit, "Failed to save the withdrawal")
	}
	subject := t.grant.SubjectID
	if _, old := oldModel(role); old {
		// The old model removes in this transaction, under the lock of the event staff and after the checks above.
		if u.old == nil {
			return model.ErrPlatform.WithMessage("The old staff model is not configured").Err()
		}
		after, oldErr := u.old.RemoveManager(txCtx, repo, eventID, subject)
		if oldErr != nil {
			return oldErr
		}
		if err = u.save(unit, "Failed to save the removal"); err != nil {
			return err
		}
		return runAfter(ctx, after)
	}
	if _, err = repo.DeleteEventStaffGrant(txCtx, postgres.DeleteEventStaffGrantParams{ID: id, EventID: eventID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return eventStaffModel.ErrStaffNotFound.Err()
		}
		return platformErr(err, "Failed to remove the grant")
	}
	before := eventJournalModel.Facts{"role": role}
	if err = u.journal(txCtx, repo, eventID, s.UserID, eventJournalModel.ActionStaffRemoved, subject, before, nil); err != nil {
		return err
	}
	if err = u.accessLog(txCtx, repo, s.UserID, eventID, "revoke", "user", subject, role, ""); err != nil {
		return err
	}
	return u.save(unit, "Failed to save the removal")
}

func (u *Staff) save(unit interface{ Save() error }, msg string) error {
	if err := unit.Save(); err != nil {
		return platformErr(err, msg)
	}
	return nil
}

// ClaimInvitations turns the open invitations of the address of a confirmed account into grants: it runs when that person
// signs in. An invitation of an approved participant is closed as refused (staff and participants exclude each other); one
// that is past its 14 days is not claimed. Each invitation is claimed in a transaction of its own, under the lock of its own
// event: a failure leaves that one open for the next sign-in and is logged, and the others go on. A failure never fails the
// sign-in: the caller logs what is returned.
func (u *Staff) ClaimInvitations(ctx context.Context, userID uuid.UUID) error {
	// Almost every sign-in has nothing to claim: ask first, without a transaction.
	open, err := u.repo.ListClaimableStaffInvitations(ctx, userID)
	if err != nil {
		return platformErr(err, "Failed to list the invitations of the address")
	}
	var failed []error
	for _, inv := range open {
		if err = u.claimOne(ctx, userID, inv); err != nil {
			log.Warn().Err(err).Str("event_id", inv.EventID.String()).Msg("A staff invitation was not claimed, it stays open")
			failed = append(failed, err)
		}
	}
	return errors.Join(failed...)
}

// claimOne claims one invitation in a transaction of its own.
func (u *Staff) claimOne(ctx context.Context, userID uuid.UUID, inv postgres.ListClaimableStaffInvitationsRow) error {
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	if err = repo.LockEventStaff(txCtx, inv.EventID); err != nil {
		return platformErr(err, "Failed to lock the staff of the event")
	}
	if err = repo.LockEventUserAccess(txCtx, postgres.LockEventUserAccessParams{EventID: inv.EventID, UserID: userID}); err != nil {
		return platformErr(err, "Failed to lock the person at the event")
	}
	// The row again, under the lock: a withdrawal, a claim or an expiry that came first is seen now.
	current, err := repo.GetStaffInvitation(txCtx, postgres.GetStaffInvitationParams{ID: inv.ID, EventID: inv.EventID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return platformErr(err, "Failed to read the invitation")
	}
	if current.ClosedAt.Valid || !current.ValidUntil.After(u.now()) {
		return nil
	}
	inv.ExpiresAt, inv.RoleKey, inv.InvitedBy = current.ExpiresAt, current.RoleKey, current.InvitedBy
	role := inv.RoleKey
	e, err := repo.GetStaffEvent(txCtx, inv.EventID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return platformErr(err, "Failed to get the event")
	}
	participant, err := repo.IsApprovedParticipant(txCtx, postgres.IsApprovedParticipantParams{EventID: inv.EventID, UserID: userID})
	if err != nil {
		return platformErr(err, "Failed to check the participants")
	}
	var after func(context.Context) error
	switch {
	case participant:
		err = u.refuse(txCtx, repo, inv, "participant")
	case role == rights.RoleEventOwner:
		after, err = u.claimHead(txCtx, repo, e, inv, userID)
	default:
		// The invitation does not outlive the rights of its author: they must still be able to give the role.
		still, stillErr := u.authorStillMayGive(txCtx, repo, inv, userID)
		if stillErr != nil {
			return stillErr
		}
		if !still {
			err = u.refuse(txCtx, repo, inv, "author")
			break
		}
		actor := inv.InvitedBy.UUID
		if !inv.InvitedBy.Valid {
			actor = userID
		}
		if observer, old := oldModel(role); old {
			// The old model makes the role in this very transaction, as the person who invited, under the lock of the event staff.
			after, _, err = u.claimOld(txCtx, repo, inv, userID, actor, observer)
		} else {
			err = u.claim(txCtx, repo, e, inv, userID, actor)
		}
	}
	if err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the claimed invitation")
	}
	if err = runAfter(ctx, after); err != nil {
		log.Warn().Err(err).Msg("The follow-up of a claimed staff invitation failed")
	}
	return nil
}

// refuse closes an invitation that will not be claimed and writes why in the journal of the event and in the access journal.
func (u *Staff) refuse(ctx context.Context, repo Repository, inv postgres.ListClaimableStaffInvitationsRow, why string) error {
	if _, err := repo.CloseStaffInvitation(ctx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "refused", Valid: true}, ID: inv.ID}); err != nil {
		return platformErr(err, "Failed to close the invitation")
	}
	facts := eventJournalModel.Facts{"role": inv.RoleKey, "why": why}
	if err := u.journal(ctx, repo, inv.EventID, uuid.Nil, eventJournalModel.ActionStaffInvitationRefused, inv.ID, nil, facts); err != nil {
		return err
	}
	return u.accessLog(ctx, repo, inv.InvitedBy.UUID, inv.EventID, "invite.withdraw", "invitation", inv.ID, inv.RoleKey, "refused: "+why)
}

// authorStillMayGive is the check of the grant again, for the author of an invitation, when the address signs in: they exist,
// are an active account, hold the staff right at the event and every right of the role. A person who invited their own
// address is held to the rule of their own roles. A failure of the check itself is an error; a missing right is false.
func (u *Staff) authorStillMayGive(ctx context.Context, repo Repository, inv postgres.ListClaimableStaffInvitationsRow, claimer uuid.UUID) (bool, error) {
	if !inv.InvitedBy.Valid {
		return false, nil
	}
	role := inv.RoleKey
	if givable, err := u.givable(ctx, repo, inv.EventID, role); err != nil || !givable {
		return false, err
	}
	// A blocked or deleted author keeps their grants (the tombstone and the rows stay), but their word no longer counts.
	if active, err := repo.IsActiveAccount(ctx, inv.InvitedBy.UUID); err != nil {
		return false, platformErr(err, "Failed to read the author of the invitation")
	} else if !active {
		return false, nil
	}
	author := subject{UserID: inv.InvitedBy.UUID}
	// Nobody changes their own roles, so an invitation a person wrote for their own address gives nothing.
	if author.UserID == claimer {
		return false, nil
	}
	var err error
	switch err = u.authorize(ctx, repo, author.UserID, inv.EventID, role); {
	case err == nil:
	case errors.Is(err, accessGroupModel.ErrNotHeld.Err()), errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()), errors.Is(err, eventStaffModel.ErrRoleNotOffered.Err()):
		return false, nil
	default:
		return false, err
	}
	// The person may have become the owner, or a moderator, since the invitation was written.
	switch err = u.personRule(ctx, repo, inv.EventID, author, claimer, role); {
	case err == nil:
		return true, nil
	case errors.Is(err, eventStaffModel.ErrOwnerProtected.Err()), errors.Is(err, accessGroupModel.ErrNotHeld.Err()):
		return false, nil
	}
	return false, err
}

// claimOld makes the moderator or the observer of an invitation through the old model, inside the transaction of the claim and as
// the person who invited. The old model refuses an account that cannot be made one (an approved participant, a platform account that
// already reads every event): that invitation is closed as refused and the others go on.
func (u *Staff) claimOld(ctx context.Context, repo Repository, inv postgres.ListClaimableStaffInvitationsRow, userID, actor uuid.UUID, observer bool) (func(context.Context) error, bool, error) {
	if u.old == nil {
		return nil, false, nil
	}
	by := rbac.ContextWithCurrentUserSession(ctx, rbac.Claims{UserID: actor})
	after, err := u.old.SetModerator(by, repo, inv.EventID, userID, observer)
	if err != nil {
		if refusedByOldModel(err) {
			return nil, false, u.refuse(ctx, repo, inv, "role")
		}
		return nil, false, err
	}
	if _, err = repo.CloseStaffInvitation(ctx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "claimed", Valid: true}, ClaimedBy: nullID(userID), ID: inv.ID}); err != nil {
		return nil, false, platformErr(err, "Failed to close the invitation")
	}
	if err = u.accessLog(ctx, repo, actor, inv.EventID, "grant", "user", userID, inv.RoleKey, "invitation"); err != nil {
		return nil, false, err
	}
	return after, true, nil
}

func refusedByOldModel(err error) bool {
	return errors.Is(err, eventManagerModel.ErrEventManagerIsParticipant.Err()) || errors.Is(err, eventManagerModel.ErrEventManagerViewerRedundant.Err()) ||
		errors.Is(err, eventManagerModel.ErrEventManagerOwnerProtected.Err())
}

// claim makes the grant of an invitation of a role of its own, in the transaction of the sign-in's claim.
func (u *Staff) claim(ctx context.Context, repo Repository, e postgres.GetStaffEventRow, inv postgres.ListClaimableStaffInvitationsRow, userID, actor uuid.UUID) error {
	if _, err := repo.InsertUserEventGrant(ctx, postgres.InsertUserEventGrantParams{EventID: inv.EventID, UserID: userID, RoleKey: inv.RoleKey,
		GrantedBy: inv.InvitedBy, ExpiresAt: inv.ExpiresAt, Reason: "invitation"}); err != nil {
		return platformErr(err, "Failed to make the grant of an invitation")
	}
	if _, err := repo.CloseStaffInvitation(ctx, postgres.CloseStaffInvitationParams{Reason: pgtype.Text{String: "claimed", Valid: true}, ClaimedBy: nullID(userID), ID: inv.ID}); err != nil {
		return platformErr(err, "Failed to close the invitation")
	}
	facts := eventJournalModel.Facts{"role": inv.RoleKey, "until": inv.ExpiresAt.Valid, "invited": true}
	if err := u.journal(ctx, repo, inv.EventID, actor, eventJournalModel.ActionStaffSet, userID, nil, facts); err != nil {
		return err
	}
	if err := u.accessLog(ctx, repo, actor, inv.EventID, "grant", "user", userID, inv.RoleKey, "invitation"); err != nil {
		return err
	}
	return u.notify(ctx, repo, e, userID, inv.RoleKey)
}
