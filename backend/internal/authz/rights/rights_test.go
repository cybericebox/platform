package rights

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

func role(t *testing.T, key string) Role {
	t.Helper()
	for _, r := range ReadyRoles() {
		if r.Key == key {
			return r
		}
	}
	t.Fatalf("no ready role %s", key)
	return Role{}
}

func TestCatalogue(t *testing.T) {
	seen := map[Right]bool{}
	for _, s := range Catalogue() {
		if seen[s.Right] {
			t.Errorf("%s is listed twice", s.Right)
		}
		seen[s.Right] = true
		if s.Description == "" {
			t.Errorf("%s has no description", s.Right)
		}
		// A requirement is listed before or after, but always exists, and never needs the right itself.
		for _, req := range s.Requires {
			spec, ok := Lookup(req)
			if !ok {
				t.Errorf("%s requires the unknown %s", s.Right, req)
			}
			if slices.Contains(spec.Requires, s.Right) {
				t.Errorf("%s and %s require each other", s.Right, req)
			}
		}
		if s.Class == ClassEvent && !strings.HasPrefix(string(s.Right), "event.") ||
			s.Class == ClassModule && !strings.HasPrefix(string(s.Right), "module.") {
			t.Errorf("%s: wrong class", s.Right)
		}
	}
	if len(seen) != 116 {
		t.Errorf("rights = %d, want 116", len(seen))
	}
}

func TestReadyRolesAreComplete(t *testing.T) {
	for _, r := range ReadyRoles() {
		if r.Builtin {
			continue
		}
		if len(r.Rights) == 0 {
			t.Errorf("%s holds nothing", r.Key)
		}
		for _, p := range Problems(r.Kind, r.Rights) {
			t.Errorf("%s: %s %s %s", r.Key, p.Right, p.Reason, p.Needs)
		}
	}
}

func TestObserversOnlyLook(t *testing.T) {
	for _, key := range []string{RoleObserver, RoleEventObserver} {
		for _, r := range role(t, key).Rights {
			s, _ := Lookup(r)
			if s.Dangerous() {
				t.Errorf("%s holds %s, which reveals or changes", key, r)
			}
			for _, verb := range []string{".edit", ".manage", ".grant", ".send", ".operate", ".review", ".answer"} {
				if strings.HasSuffix(string(r), verb) {
					t.Errorf("%s holds %s, which changes", key, r)
				}
			}
		}
	}
}

// The owner of an event holds every right that acts inside it, so the owner can hand out every ready role of an event
// and nobody needs an exception to the delegation rule.
func TestTheOwnerHandsOutEveryEventRole(t *testing.T) {
	owner := NewSet(role(t, RoleEventOwner).Rights...)
	for _, s := range Catalogue() {
		platformOnly := slices.Contains([]Right{EventCreate, EventDelete, EventLimitsEdit, EventStatsSource}, s.Right)
		if s.Class == ClassEvent && owner.Has(s.Right) == platformOnly {
			t.Errorf("owner and %s: held = %v", s.Right, owner.Has(s.Right))
		}
	}
	for _, r := range ReadyRoles() {
		if r.Kind == KindEvent {
			if missing := owner.Missing(NewSet(r.Rights...)); len(missing) != 0 {
				t.Errorf("the owner cannot give %s: lacks %v", r.Key, missing)
			}
		}
	}
}

// The connection to Cyber Brain is held by the built-in full access alone: no ready role names it.
func TestOnlyFullAccessHoldsTheBrainConnection(t *testing.T) {
	for _, r := range ReadyRoles() {
		if slices.Contains(r.Rights, BrainConnection) || r.Builtin != (r.Key == RoleFullAccess) {
			t.Errorf("%s: holds %s or is unexpectedly built in", r.Key, BrainConnection)
		}
	}
	if s, ok := Lookup(BrainConnection); !ok || !s.RequiresSecondFactor || !s.AllOnly {
		t.Errorf("%s = %+v", BrainConnection, s)
	}
}

func TestAdministrator(t *testing.T) {
	admin := NewSet(role(t, RoleAdministrator).Rights...)
	for _, r := range []Right{RolesManage, AuditAddresses, SettingsView, SettingsEdit, InfraView, ErrorsView, MailView, TemplatesEdit, ModuleExportSecrets, ModuleElevationDecide} {
		if admin.Has(r) {
			t.Errorf("the administrator holds %s", r)
		}
	}
	for _, s := range Catalogue() {
		if s.Class == ClassEvent && !admin.Has(s.Right) {
			t.Errorf("the administrator lacks %s", s.Right)
		}
	}
}

func TestHeld(t *testing.T) {
	now := time.Now()
	event, other, module := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	g := Grants{
		All: []Grant{
			{Rights: []Right{EventTasksEdit, ModuleList}},
			{Rights: []Right{SettingsView}, ExpiresAt: now.Add(-time.Second)},
		},
		Events:  map[uuid.UUID][]Grant{event: {{Rights: []Right{EventSee, EventOpen, EventTasksView, ModuleList, ModuleOpenFull, UsersView, EventCreate}}}},
		Modules: map[uuid.UUID][]Grant{module: {{Rights: []Right{ModuleList, ModuleUse, EventSee, "nothing"}}}},
	}
	has := func(o Object, r Right) bool { return g.Held(now, o).Has(r) }

	if has(All(), EventTasksEdit) {
		t.Error("a right without its requirement does nothing")
	}
	if !has(Event(event), EventTasksEdit) || has(Event(other), EventTasksEdit) {
		t.Error("a requirement may come from another grant that reaches the object")
	}
	if has(All(), SettingsView) {
		t.Error("an expired grant holds nothing")
	}
	if has(Event(event), UsersView) || has(Event(event), EventCreate) {
		t.Error("an event grant gives no right of the platform")
	}
	if !has(Module(module, uuid.Nil), ModuleUse) || has(Module(module, uuid.Nil), EventSee) || has(Module(other, uuid.Nil), ModuleUse) {
		t.Error("a module grant gives module rights on its module only")
	}
	if !has(Module(other, event), ModuleOpenFull) || has(Module(other, event), EventOpen) || has(Module(other, uuid.Nil), ModuleOpenFull) {
		t.Error("an event grant reaches the modules the event owns, and no other")
	}
	if got := g.Scopes(now, ModuleList); !got.All {
		t.Errorf("module.list is held on everything: %+v", got)
	}
	if got := g.Scopes(now, EventOpen); got.All || !slices.Equal(got.Events, []uuid.UUID{event}) {
		t.Errorf("event.open scopes = %+v", got)
	}
	if got := g.Scopes(now, ModuleUse); !slices.Equal(got.Modules, []uuid.UUID{module}) {
		t.Errorf("module.use scopes = %+v", got)
	}
}

type fixedStore struct{ g Grants }

func (s fixedStore) Grants(context.Context, uuid.UUID) (Grants, error) { return s.g, nil }

type factor bool

func (f factor) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return bool(f), nil }

func TestSecondFactorRights(t *testing.T) {
	var got []Right
	for _, s := range Catalogue() {
		if s.RequiresSecondFactor {
			got = append(got, s.Right)
		}
		// Nothing that works without a factor depends on a right that sleeps without one.
		for _, req := range s.Requires {
			if spec, _ := Lookup(req); spec.RequiresSecondFactor && !s.RequiresSecondFactor {
				t.Errorf("%s requires %s, which needs a second factor", s.Right, req)
			}
		}
	}
	if len(got) != len(secondFactorRights) || len(got) != 24 {
		t.Errorf("rights with a second factor = %d: %v", len(got), got)
	}
	// The ordinary work of a jury, a moderator and an author needs none.
	for _, key := range []string{RoleEventJury, RoleModuleAuthor} {
		for _, r := range role(t, key).Rights {
			if s, _ := Lookup(r); s.RequiresSecondFactor {
				t.Errorf("%s holds %s, which needs a second factor", key, r)
			}
		}
	}
}

// secretsWithoutFactor are the rights that reveal secrets and still work without a second factor, each with the reason.
var secretsWithoutFactor = map[Right]string{}

// A right that reveals secrets needs a second factor, unless it is listed with a reason.
func TestRightsThatRevealSecretsNeedASecondFactor(t *testing.T) {
	for _, s := range Catalogue() {
		reason, excepted := secretsWithoutFactor[s.Right]
		switch needs := s.Reveals&RevealsSecrets != 0 && !s.RequiresSecondFactor; {
		case needs && !excepted:
			t.Errorf("%s reveals secrets and needs no second factor", s.Right)
		case excepted && (!needs || reason == ""):
			t.Errorf("%s: a stale exception or one without a reason", s.Right)
		}
	}
}

func TestRightsSleepWithoutSecondFactor(t *testing.T) {
	ctx := context.Background()
	user, event := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	full := fixedStore{Grants{All: []Grant{{Full: true}}}}
	onEvent := fixedStore{Grants{Events: map[uuid.UUID][]Grant{event: {{Rights: role(t, RoleEventOwner).Rights}}}}}

	for name, c := range map[string]*Checker{"no factor": NewChecker(full, factor(false), nil), "no factor source": NewChecker(full, nil, nil)} {
		if ok, err := c.Check(ctx, user, SettingsView, All()); !ok || err != nil {
			t.Errorf("%s: ordinary work goes on: %v %v", name, ok, err)
		}
		if ok, err := c.Check(ctx, user, SettingsEdit, All()); ok || !errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
			t.Errorf("%s: full access sleeps too: %v %v", name, ok, err)
		}
		access, err := c.Access(ctx, user, All())
		if err != nil || access.Active.Has(RolesGrant) || !access.Inactive.Has(RolesGrant) || !access.Active.Has(RolesView) {
			t.Errorf("%s: held but inactive: %v", name, err)
		}
		if _, err = c.Scopes(ctx, user, EventDelete); !errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
			t.Errorf("%s: scopes of a sleeping right: %v", name, err)
		}
		if s, err := c.Scopes(ctx, user, EventSee); err != nil || !s.All {
			t.Errorf("%s: scopes of an awake right: %+v %v", name, s, err)
		}
	}

	// The rule is the same for a grant on one event.
	if ok, err := NewChecker(onEvent, factor(false), nil).Check(ctx, user, EventStaffGrant, Event(event)); ok || !errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
		t.Errorf("event grant without factor: %v %v", ok, err)
	}
	// A right that is not held is just refused.
	if ok, err := NewChecker(onEvent, factor(false), nil).Check(ctx, user, SettingsEdit, All()); ok || err != nil {
		t.Errorf("not held: %v %v", ok, err)
	}
	for name, c := range map[string]*Checker{"with factor": NewChecker(onEvent, factor(true), nil), "switched off": NewChecker(onEvent, FactorsOff, nil)} {
		if ok, err := c.Check(ctx, user, EventStaffGrant, Event(event)); !ok || err != nil {
			t.Errorf("%s: %v %v", name, ok, err)
		}
	}
}

func TestNobodyHoldsNothing(t *testing.T) {
	c := NewChecker(fixedStore{Grants{All: []Grant{{Full: true}}}}, FactorsOff, nil)
	if ok, err := c.Check(context.Background(), uuid.Nil, UsersView, All()); ok || err != nil {
		t.Errorf("nobody: %v %v", ok, err)
	}
	if ok, err := c.Check(context.Background(), uuid.Must(uuid.NewV7()), UsersView, All()); !ok || err != nil {
		t.Errorf("full access: %v %v", ok, err)
	}
}
