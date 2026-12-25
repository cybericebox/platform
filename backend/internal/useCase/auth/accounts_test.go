package auth_test

import (
	"context"
	"sync"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// testRoles is the platform role of the people of the tests, by account: what the rule of the accounts reads.
var testRoles sync.Map

func holdsRole(userID uuid.UUID, role rbac.Role) { testRoles.Store(userID, role) }

// directRoles answers the grants of a test account from what holdsRole recorded.
func directRoles(repo *postgresMocks.MockQuerier) {
	repo.EXPECT().ListUserRolesOf(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, ids []uuid.UUID) ([]postgres.ListUserRolesOfRow, error) {
		out := []postgres.ListUserRolesOfRow{}
		for _, id := range ids {
			if role, ok := testRoles.Load(id); ok {
				out = append(out, postgres.ListUserRolesOfRow{ID: id, Roles: []string{string(role.(rbac.Role))}})
			}
		}
		return out, nil
	}).AnyTimes()
	repo.EXPECT().ListUserDirectRoles(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, id uuid.UUID) ([]string, error) {
		if role, ok := testRoles.Load(id); ok && role.(rbac.Role) != rbac.RoleUser {
			return []string{string(role.(rbac.Role))}, nil
		}
		return nil, nil
	}).AnyTimes()
}

type testGrants struct{}

func (testGrants) Grants(_ context.Context, userID uuid.UUID) (rights.Grants, error) {
	role, ok := testRoles.Load(userID)
	if !ok {
		return rights.Grants{}, nil
	}
	for _, ready := range rights.ReadyRoles() {
		if ready.Key == string(role.(rbac.Role)) {
			return rights.Grants{All: []rights.Grant{{Role: ready.Key, Full: ready.Builtin, Rights: ready.Rights}}}, nil
		}
	}
	return rights.Grants{}, nil
}

func (g testGrants) RecordGrants(ctx context.Context, userID uuid.UUID) (rights.Grants, error) {
	return g.Grants(ctx, userID)
}

func (testGrants) RoleSet(_ context.Context, key string) (rights.Set, bool, error) {
	for _, ready := range rights.ReadyRoles() {
		if ready.Key == key {
			if ready.Builtin {
				return rights.AllRights(), true, nil
			}
			return rights.NewSet(ready.Rights...), true, nil
		}
	}
	return nil, false, nil
}

func testAccounts() *rights.Accounts {
	return rights.NewAccounts(rights.NewChecker(testGrants{}, rights.FactorsOff, nil), testGrants{})
}

// nobodyHoldsFullAccess is a fresh platform: the configured address may be given full access.
func nobodyHoldsFullAccess(repo *postgresMocks.MockQuerier) {
	repo.EXPECT().PermanentFullAccessExists(gomock.Any()).Return(false, nil).AnyTimes()
}
