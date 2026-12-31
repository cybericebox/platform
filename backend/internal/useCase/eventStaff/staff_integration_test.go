package eventStaff_test

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
	"github.com/cybericebox/platform/backend/pkg/email"
)

var epoch = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

// fixture is one database with one event and the people the tests need.
type fixture struct {
	rights *rights.Checker
	t      *testing.T
	db     *testhelpers.TestDB
	uc     *eventStaff.Staff
	mail   *fakeMail
	old    *fakeOld
	event  eventModel.Event
	owner  uuid.UUID
}

type fakeMail struct {
	mu   sync.Mutex
	sent []email.Message
	fail bool
}

func (m *fakeMail) Deliver(_ context.Context, _ *uuid.UUID, msg email.Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail {
		return errors.New("smtp down")
	}
	m.sent = append(m.sent, msg)
	return nil
}

// fakeOld writes the staff of the old routes as the event use case does, without its laboratory follow-up.
type fakeOld struct {
	db *testhelpers.TestDB
	// unprotected: the fake overwrites any role, the owner's too, so a test proves that the use case never asks.
	unprotected bool
	calls       int
	// refuse is returned before anything is written (the old model's refusals); failAfter after the write (the transaction must undo it).
	refuse, failAfter error
}

// queries writes in the transaction of the page, as the real old model does.
func (o *fakeOld) queries(ctx context.Context) *postgres.Queries {
	if tx, ok := postgres.TransactionFromContext(ctx); ok {
		return postgres.New(tx)
	}
	return postgres.New(o.db.Pool)
}

func (o *fakeOld) SetModerator(ctx context.Context, _ eventStaff.Repository, eventID, userID uuid.UUID, observer bool) (func(context.Context) error, error) {
	o.calls++
	if o.refuse != nil {
		return nil, o.refuse
	}
	role := int16(1)
	if observer {
		role = 2
	}
	if o.unprotected {
		if err := o.queries(ctx).DeleteUserEventGrants(ctx, postgres.DeleteUserEventGrantsParams{EventID: eventID, UserID: userID}); err != nil {
			return nil, err
		}
	}
	_, err := o.queries(ctx).UpsertEventManager(ctx, postgres.UpsertEventManagerParams{EventID: eventID, UserID: userID, Role: role, CreatedAt: time.Now()})
	if errors.Is(err, pgx.ErrNoRows) {
		err = nil
	}
	if err == nil && o.failAfter != nil {
		err = o.failAfter
	}
	return nil, err
}

// SetHead is the real one of the event use case: the head of an event is not worth faking.
func (o *fakeOld) SetHead(ctx context.Context, repo eventStaff.Repository, eventID, userID uuid.UUID) ([]uuid.UUID, func(context.Context) error, error) {
	events := event.NewEventUseCase(event.Dependencies{
		Repo: o.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(o.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	previous, _, err := events.SetEventHeadIn(ctx, repo.(event.IRepository), eventID, userID)
	if err == nil && o.failAfter != nil {
		err = o.failAfter
	}
	// The follow-up reaches the laboratory, which these tests do not have.
	return previous, nil, err
}

func (o *fakeOld) RemoveManager(ctx context.Context, _ eventStaff.Repository, eventID, userID uuid.UUID) (func(context.Context) error, error) {
	_, err := o.queries(ctx).DeleteNonOwnerEventManager(ctx, postgres.DeleteNonOwnerEventManagerParams{EventID: eventID, UserID: userID})
	return nil, err
}

// denied takes some rights away from whatever the store gives, for a caller who lacks a right the ready roles always
// come with.
type denied struct {
	rights.Store
	deny []rights.Right
}

func (d denied) Grants(ctx context.Context, userID uuid.UUID) (rights.Grants, error) {
	g, err := d.Store.Grants(ctx, userID)
	strip := func(list []rights.Grant) {
		for i := range list {
			list[i].Rights = slices.DeleteFunc(slices.Clone(list[i].Rights), func(r rights.Right) bool { return slices.Contains(d.deny, r) })
		}
	}
	strip(g.All)
	for _, list := range g.Events {
		strip(list)
	}
	return g, err
}

func (f *fixture) build(checker *rights.Checker) *eventStaff.Staff {
	return eventStaff.New(eventStaff.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(f.db.Pool)),
		Rights: checker, Old: f.old, Mail: f.mail, EventDomain: "events.test", InvitationPause: -1,
	})
}

func (f *fixture) fullUC() *eventStaff.Staff { return f.build(f.rights) }

func (f *fixture) without(deny ...rights.Right) *eventStaff.Staff {
	return f.build(rights.NewChecker(denied{Store: rightsRepo.New(f.db.Queries), deny: deny}, rights.FactorsOff, nil))
}

func (f *fixture) withoutDeleteKey() *eventStaff.Staff { return f.without(rights.EventStaffRevoke) }

func newFixture(t *testing.T) *fixture {
	t.Helper()
	return newFixtureOn(t, testhelpers.SetupTestDB(t))
}

func newFixtureOn(t *testing.T, db *testhelpers.TestDB) *fixture {
	t.Helper()
	testhelpers.GrantAccountRoles(t, db)
	f := &fixture{t: t, db: db, mail: &fakeMail{}, old: &fakeOld{db: db}}
	f.rights = rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil)
	f.uc = eventStaff.New(eventStaff.Dependencies{
		Repo: db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(db.Pool)),
		Rights: f.rights, Old: f.old, Mail: f.mail, EventDomain: "events.test", InvitationPause: -1,
	})
	f.owner = f.user("owner@x.test", "active", "user")
	created, err := eventRepo.New(db.Queries).Create(context.Background(), mustEvent(t, "cup", f.owner))
	require.NoError(t, err)
	f.event = created
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_owner', now())`, f.event.ID, f.owner)
	return f
}

func mustEvent(t *testing.T, tag string, creator uuid.UUID) eventModel.Event {
	t.Helper()
	// The database compares the archive with its own clock: the event must not run out as the calendar goes on.
	e, err := eventModel.NewEvent(tag, "Event "+tag, epoch, epoch.AddDate(100, 0, 0), creator, epoch)
	require.NoError(t, err)
	return e
}

func (f *fixture) exec(sql string, args ...any) {
	f.t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(f.t, err)
}

func (f *fixture) scalar(sql string, args ...any) int {
	f.t.Helper()
	var n int
	require.NoError(f.t, f.db.Pool.QueryRow(context.Background(), sql, args...).Scan(&n))
	return n
}

func (f *fixture) user(mail, status, role string) uuid.UUID {
	f.t.Helper()
	id := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO users (id, email, first_name, last_name, role, status, email_confirmed, last_seen, created_at)
VALUES ($1, $2, 'A', 'B', $3, $4, true, now(), now())`, id, mail, role, status)
	return id
}

func (f *fixture) event2(tag string) eventModel.Event {
	f.t.Helper()
	e, err := eventRepo.New(f.db.Queries).Create(context.Background(), mustEvent(f.t, tag, f.owner))
	require.NoError(f.t, err)
	return e
}

// as is the context of a request of the user: the session carries the access_version read now, like the middleware does.
func (f *fixture) as(user uuid.UUID) context.Context {
	f.t.Helper()
	var role string
	var version int64
	require.NoError(f.t, f.db.Pool.QueryRow(context.Background(), `SELECT role::text, access_version FROM users WHERE id = $1`, user).Scan(&role, &version))
	return rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: user, Role: rbac.Role(role), AccessVersion: version})
}

func (f *fixture) makeManager(role int, user uuid.UUID) {
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, CASE $3::int WHEN 0 THEN 'event_owner' WHEN 1 THEN 'event_moderator' ELSE 'event_observer' END, now())`, f.event.ID, user, role)
}

func (f *fixture) grantRow(eventID, user uuid.UUID, role string, expires *time.Time) {
	f.exec(`INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key, expires_at) VALUES ($1, 'user', $2, $3, $4)`, eventID, user, role, expires)
}

func (f *fixture) group(name string, members ...uuid.UUID) uuid.UUID {
	g := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO access_groups (id, name) VALUES ($1, $2)`, g, name)
	for _, m := range members {
		f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, g, m)
	}
	return g
}

func (f *fixture) groupGrant(g uuid.UUID, eventID uuid.UUID, role string) {
	f.exec(`INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, $3)`, eventID, g, role)
}

func (f *fixture) holds(user uuid.UUID, right rights.Right) bool {
	f.t.Helper()
	ok, err := f.rights.Check(context.Background(), user, right, rights.Event(f.event.ID))
	require.NoError(f.t, err)
	return ok
}

func (f *fixture) roles(user uuid.UUID) map[string]bool {
	f.t.Helper()
	rows, err := f.db.Pool.Query(context.Background(), `SELECT role_key FROM event_access_grants WHERE event_id = $1 AND subject_type = 'user' AND subject_id = $2`, f.event.ID, user)
	require.NoError(f.t, err)
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var r string
		require.NoError(f.t, rows.Scan(&r))
		out[r] = true
	}
	return out
}

func (f *fixture) journalActions() []string {
	f.t.Helper()
	rows, err := f.db.Pool.Query(context.Background(), `SELECT action FROM event_journal WHERE event_id = $1 ORDER BY at, id`, f.event.ID)
	require.NoError(f.t, err)
	defer rows.Close()
	var out []string
	for rows.Next() {
		var a string
		require.NoError(f.t, rows.Scan(&a))
		out = append(out, a)
	}
	return out
}

func (f *fixture) itemFor(ctx context.Context, role string, mail string) *eventStaff.Item {
	f.t.Helper()
	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(f.t, err)
	for i := range l.Items {
		if l.Items[i].Role == role && (l.Items[i].Email == mail || mail == "") {
			return &l.Items[i]
		}
	}
	return nil
}

// givingManager is a manager of the event who can give roles.
func (f *fixture) givingManager() context.Context {
	m := f.user("giver-"+uuid.Must(uuid.NewV4()).String()[:6]+"@x.test", "active", "user")
	f.grantRow(f.event.ID, m, "event_manager", nil)
	return f.as(m)
}
