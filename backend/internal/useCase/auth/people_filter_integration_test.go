package auth_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/cybericebox/platform/backend/pkg/password"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// holding is a rights store of one caller.
type holding rights.Grants

func (h holding) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants(h), nil
}

// factor says whether the caller added a second factor.
type factor bool

func (f factor) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return bool(f), nil }

func holds(g rights.Grants) context.Context { return holdsWith(g, true) }

func holdsWith(g rights.Grants, secondFactor bool) context.Context {
	ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser})
	return rights.WithChecker(ctx, rights.NewChecker(holding(g), factor(secondFactor), nil))
}

func granted(r ...rights.Right) rights.Grants {
	return rights.Grants{All: []rights.Grant{{Role: "test", Rights: r}}}
}

func TestListUsers_PeopleFilters(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	bg := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(bg, sql, args...)
		require.NoError(t, err)
	}
	person := func(name string, seenDaysAgo int) uuid.UUID {
		u := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), name+"@test.test", time.Now())
		created, err := userRepo.New(db.Queries).Create(bg, u)
		require.NoError(t, err)
		exec(`UPDATE users SET status = 'active', first_name = $2, last_seen = now() - make_interval(days => $3) WHERE id = $1`, created.ID, name, seenDaysAgo)
		return created.ID
	}
	member, player, staff, both, old := person("member", 1), person("player", 1), person("staff", 1), person("both", 1), person("old", 100)

	event := func(tag string) uuid.UUID {
		e, err := eventModel.NewEvent(tag, "Event "+tag, time.Now(), time.Now().Add(time.Hour), member, time.Now())
		require.NoError(t, err)
		created, err := eventRepo.New(db.Queries).Create(bg, e)
		require.NoError(t, err)
		return created.ID
	}
	first, second := event("filters-one"), event("filters-two")
	group := func(name string, archived bool, members ...uuid.UUID) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO access_groups (id, name) VALUES ($1, $2)`, id, name)
		for _, m := range members {
			exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, id, m)
		}
		if archived {
			exec(`UPDATE access_groups SET archived_at = now() WHERE id = $1`, id)
		}
		return id
	}
	red, blue, gone := group("Red", false, member, both), group("Blue", false, old), group("Gone", true, player)
	join := func(e, u uuid.UUID, status int) {
		exec(`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`, e, u, status)
	}
	join(first, player, 2)
	join(first, both, 2)
	join(second, old, 2)
	join(first, member, 1) // not approved: not a participant of the filter
	exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager'), ($1, $3, 'event_manager')`, first, staff, both)

	uc := auth.NewAuthUseCase(auth.Dependencies{
		Sessions: testSessions(t), Accounts: testAccounts(), Repo: db.Queries,
		Token:    token.MustNew(token.Config{TokenSignature: "test-signing-key-that-is-long-enough"}),
		Password: password.New(password.Config{HashCost: 4}), Notifier: &fakeNotifier{}, Config: config.AuthConfig{},
	})
	ctx := holds(granted(rights.UsersView, rights.RolesView, rights.GroupsManage, rights.EventSee))

	sorted := func(ids []uuid.UUID) []string {
		out := []string{}
		for _, id := range ids {
			out = append(out, id.String())
		}
		slices.Sort(out)
		return out
	}
	// Both the paged table and the cursor list answer the same, with the same total.
	expect := func(t *testing.T, f auth.PeopleFilter, want ...uuid.UUID) {
		t.Helper()
		for _, page := range []int{1, 0} {
			res, err := uc.ListUsers(ctx, auth.UsersFilter{PeopleFilter: f, Page: page, PageSize: 50})
			require.NoError(t, err)
			got := []uuid.UUID{}
			for _, u := range res.Users {
				got = append(got, u.ID)
			}
			require.Equal(t, sorted(want), sorted(got), "page %d", page)
			require.EqualValues(t, len(want), res.Total, "total of page %d", page)
		}
		facet, err := uc.UserFacets(ctx, "status", auth.UsersFilter{PeopleFilter: f})
		require.NoError(t, err)
		require.EqualValues(t, len(want), facet["active"], "facet")
	}
	ids := func(v ...uuid.UUID) []uuid.UUID { return v }
	part := auth.PartParticipants

	expect(t, auth.PeopleFilter{}, member, player, staff, both, old)
	expect(t, auth.PeopleFilter{GroupIDs: ids(red)}, member, both)
	expect(t, auth.PeopleFilter{GroupIDs: ids(red, blue)}, member, both, old)
	expect(t, auth.PeopleFilter{EventIDs: ids(first), EventPart: part}, player, both)
	expect(t, auth.PeopleFilter{EventIDs: ids(first, second), EventPart: part}, player, both, old)
	expect(t, auth.PeopleFilter{EventIDs: ids(first), EventPart: auth.PartStaff}, staff, both)
	expect(t, auth.PeopleFilter{EventIDs: ids(first), EventPart: auth.PartEveryone}, player, staff, both)
	expect(t, auth.PeopleFilter{ActiveDays: 30}, member, player, staff, both)
	expect(t, auth.PeopleFilter{GroupIDs: ids(red), EventIDs: ids(first), EventPart: part}, both)
	expect(t, auth.PeopleFilter{GroupIDs: ids(blue), ActiveDays: 30})
	expect(t, auth.PeopleFilter{EventIDs: ids(first, second), EventPart: part, ActiveDays: 30}, player, both)

	refused := func(ctx context.Context, f auth.PeopleFilter, want appErr.ErrorCreator) {
		t.Helper()
		_, err := uc.ListUsers(ctx, auth.UsersFilter{PeopleFilter: f, Page: 1})
		require.True(t, want.Err().Is(err), "list: %v", err)
		_, err = uc.UserFacets(ctx, "status", auth.UsersFilter{PeopleFilter: f})
		require.True(t, want.Err().Is(err), "facet: %v", err)
	}
	only := holds(granted(rights.UsersView))
	refused(only, auth.PeopleFilter{GroupIDs: ids(red)}, appErr.ErrForbidden)
	refused(only, auth.PeopleFilter{EventIDs: ids(first), EventPart: part}, appErr.ErrForbidden)
	// The right to see one event opens the filter of that event alone.
	one := holds(rights.Grants{
		All:    []rights.Grant{{Role: "test", Rights: []rights.Right{rights.UsersView}}},
		Events: map[uuid.UUID][]rights.Grant{first: {{Role: "test", Rights: []rights.Right{rights.EventSee}}}},
	})
	_, err := uc.ListUsers(one, auth.UsersFilter{PeopleFilter: auth.PeopleFilter{EventIDs: ids(first), EventPart: part}, Page: 1})
	require.NoError(t, err)
	refused(one, auth.PeopleFilter{EventIDs: ids(first, second), EventPart: part}, appErr.ErrForbidden)

	asleep := holdsWith(granted(rights.UsersView, rights.RolesView, rights.GroupsManage), false)
	refused(asleep, auth.PeopleFilter{GroupIDs: ids(red)}, secondFactorModel.ErrSecondFactorNeeded)

	refused(ctx, auth.PeopleFilter{GroupIDs: ids(gone)}, appErr.ErrInvalidData)
	refused(ctx, auth.PeopleFilter{GroupIDs: ids(uuid.Must(uuid.NewV7()))}, appErr.ErrInvalidData)
	refused(ctx, auth.PeopleFilter{EventIDs: ids(uuid.Must(uuid.NewV7())), EventPart: part}, appErr.ErrInvalidData)
}
