package authz_test

import (
	"slices"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/authz/authztest"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
)

func member(r eventManagerModel.Role) *eventManagerModel.Role { return &r }

type eventKeysCase struct {
	name       string
	role       rbac.Role
	membership *eventManagerModel.Role
	// the same caller as the key check sees them: the grant that stands for the role and the membership
	store func(event uuid.UUID) authz.GrantStore
	// reads, managesGate, managesKeys: event.read and event.settings.update. A platform administrator without a role in
	// the event reads it and does not manage it; the only difference is the super admin, whose wildcard holds every
	// key in the keys mode and who manages only as a member today.
	reads, managesGate, managesKeys bool
}

func eventKeysCases() []eventKeysCase {
	return []eventKeysCase{
		{"owner", rbac.RoleUser, member(eventManagerModel.RoleOwner), func(e uuid.UUID) authz.GrantStore { return authztest.AtEvent(e, authz.EventOwner) }, true, true, true},
		{"moderator", rbac.RoleUser, member(eventManagerModel.RoleManager), func(e uuid.UUID) authz.GrantStore { return authztest.AtEvent(e, authz.EventModerator) }, true, true, true},
		{"observer", rbac.RoleUser, member(eventManagerModel.RoleViewer), func(e uuid.UUID) authz.GrantStore { return authztest.AtEvent(e, authz.EventObserver) }, true, false, false},
		{"admin viewer", rbac.RoleAdminViewer, nil, func(uuid.UUID) authz.GrantStore { return authztest.Platform(authz.AdminViewer) }, true, false, false},
		{"admin", rbac.RoleAdmin, nil, func(uuid.UUID) authz.GrantStore { return authztest.Platform(authz.Admin) }, true, false, false},
		{"super admin", rbac.RoleSuperAdmin, nil, func(uuid.UUID) authz.GrantStore { return authztest.Platform(authz.SuperAdmin) }, true, false, true},
		{"user without a role in the event", rbac.RoleUser, nil, func(uuid.UUID) authz.GrantStore { return authztest.Store{} }, false, false, false},
	}
}

func keyList(t *testing.T, c eventKeysCase, mode authz.Mode, event uuid.UUID) []authz.Key {
	t.Helper()
	actor := uuid.Must(uuid.NewV7())
	ctx := authztest.Context(t.Context(), mode, c.store(event), actor, c.role)
	keys, err := authz.DecideKeys(ctx, "test", func() ([]authz.Key, error) { return authz.LegacyEventKeys(c.role, c.membership), nil },
		func(h authz.Holds) ([]authz.Key, error) { return authz.HeldEventKeys(h, event) })
	if err != nil {
		t.Fatal(err)
	}
	return keys
}

// The gate list is what today's roles give: the owner and the moderator write, the observer only reads, a user with
// no role in the event holds nothing, and the lists hold event keys only, in catalogue order.
func TestLegacyEventKeys(t *testing.T) {
	for _, tc := range []struct {
		name       string
		role       rbac.Role
		membership *eventManagerModel.Role
		has, lacks []authz.Key
	}{
		{"owner", rbac.RoleUser, member(eventManagerModel.RoleOwner), []authz.Key{authz.EventRead, authz.EventSettingsUpdate, authz.EventExport, authz.EventStatsSensitiveRead}, nil},
		{"moderator", rbac.RoleUser, member(eventManagerModel.RoleManager), []authz.Key{authz.EventRead, authz.EventSettingsUpdate, authz.EventStatsRead}, nil},
		{"observer", rbac.RoleUser, member(eventManagerModel.RoleViewer), []authz.Key{authz.EventRead, authz.EventStatsRead}, []authz.Key{authz.EventSettingsUpdate, authz.EventExport, authz.EventStatsSensitiveRead}},
		{"admin viewer", rbac.RoleAdminViewer, nil, []authz.Key{authz.EventRead, authz.EventStatsRead}, []authz.Key{authz.EventSettingsUpdate, authz.EventStatsSensitiveRead}},
		{"user without a role", rbac.RoleUser, nil, nil, []authz.Key{authz.EventRead, authz.EventSettingsUpdate}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := authz.LegacyEventKeys(tc.role, tc.membership)
			for _, k := range tc.has {
				if !slices.Contains(got, k) {
					t.Errorf("missing %s", k)
				}
			}
			for _, k := range tc.lacks {
				if slices.Contains(got, k) {
					t.Errorf("must not hold %s", k)
				}
			}
			var last = -1
			for _, k := range got {
				spec, ok := authz.Lookup(k)
				if !ok || !spec.Allows(authz.ScopeEvent) {
					t.Errorf("%s is not an event key", k)
				}
				at := slices.IndexFunc(authz.Catalogue(), func(s authz.KeySpec) bool { return s.Key == k })
				if at <= last {
					t.Errorf("%s is out of catalogue order", k)
				}
				last = at
			}
		})
	}
}

// Gate and compare answer with the gate list, keys with the key check; the three modes agree on who may do what
// where the roles of today and the built-in roles are meant to give the same.
func TestEventKeysByMode(t *testing.T) {
	event := uuid.Must(uuid.NewV7())
	for _, c := range eventKeysCases() {
		t.Run(c.name, func(t *testing.T) {
			want := authz.LegacyEventKeys(c.role, c.membership)
			for _, mode := range []authz.Mode{authz.ModeGate, authz.ModeCompare} {
				if got := keyList(t, c, mode, event); !slices.Equal(got, want) {
					t.Errorf("%s: got %v, want the gate list %v", mode, got, want)
				}
			}
			keys := keyList(t, c, authz.ModeKeys, event)
			if len(want) == 0 && len(keys) != 0 {
				t.Errorf("keys: %v, want none", keys)
			}
			// The two lists may differ where the built-in roles are meant to differ from today's (the staff keys, the task
			// library); what must hold in both is who reads and who writes the settings.
			for i, list := range [][]authz.Key{want, keys} {
				manages := c.managesGate
				if i == 1 {
					manages = c.managesKeys
				}
				if manages != slices.Contains(list, authz.EventSettingsUpdate) {
					t.Errorf("list %d: settings update held=%v, want %v", i, !manages, manages)
				}
				if c.reads != slices.Contains(list, authz.EventRead) {
					t.Errorf("list %d: event read held=%v, want %v", i, !c.reads, c.reads)
				}
			}
		})
	}
}

func only(a, b []authz.Key) []authz.Key {
	var out []authz.Key
	for _, k := range a {
		if !slices.Contains(b, k) {
			out = append(out, k)
		}
	}
	return out
}
