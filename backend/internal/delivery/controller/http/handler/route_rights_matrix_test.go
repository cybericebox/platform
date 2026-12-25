package handler

import (
	"context"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
)

const rightsMatrixPath = "testdata/routes.rights-matrix"

var (
	matrixUser         = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000a1")
	matrixEvent        = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000e1")
	matrixOtherEvent   = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000e2")
	matrixModule       = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000b1")
	matrixOtherModule  = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000b2")
	matrixOwnedModule  = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000b3")
	matrixFile         = uuid.FromStringOrNil("0190a1b2-0000-7000-8000-0000000000f1")
	matrixNoFactor     = factorState(false)
	matrixWithFactor   = factorState(true)
	matrixModuleOwners = map[uuid.UUID]uuid.UUID{matrixOwnedModule: matrixEvent}
)

type factorState bool

func (f factorState) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return bool(f), nil }

type grantsStore struct{ grants rights.Grants }

func (s grantsStore) Grants(context.Context, uuid.UUID) (rights.Grants, error) { return s.grants, nil }

type matrixObjects struct{}

func (matrixObjects) ModuleOwner(_ context.Context, id uuid.UUID) (uuid.UUID, error) {
	return matrixModuleOwners[id], nil
}

func (matrixObjects) FileModules(context.Context, uuid.UUID) ([]uuid.UUID, error) {
	return []uuid.UUID{matrixModule}, nil
}

type target struct{ event, module uuid.UUID }

func admit(t *testing.T, s routeSummary, g rights.Grants, factor factorState, on target) routerights.Verdict {
	t.Helper()
	param := func(name string) string {
		if !slices.Contains(strings.Split(s.path, "/"), ":"+name) {
			return ""
		}
		switch {
		case name == "id" && (s.decl.Scope.Kind() == "event" || s.decl.Scope.Kind() == "own-team"):
			return on.event.String()
		case name == "id":
			return on.module.String()
		case name == "fileID":
			return matrixFile.String()
		}
		return uuid.Nil.String()
	}
	v, _, _, err := routerights.Admit(context.Background(), rights.NewChecker(grantsStore{g}, factor, nil), matrixObjects{}, routerights.Request{
		UserID: matrixUser, Method: s.method, Path: s.path, Decl: *s.decl, Param: param, Tenant: on.event,
	})
	if err != nil {
		t.Fatalf("%s %s: %v", s.method, s.path, err)
	}
	return v
}

func grantOf(r rights.Role) rights.Grant {
	return rights.Grant{Role: r.Key, Full: r.Builtin, Rights: r.Rights}
}

func onAll(g rights.Grant) rights.Grants { return rights.Grants{All: []rights.Grant{g}} }

func listedRoutes(t *testing.T) []routeSummary {
	t.Helper()
	var out []routeSummary
	for _, s := range buildRoutePolicy(t) {
		if _, listed := routerights.Of(s.method, s.path); listed {
			out = append(out, s)
		}
	}
	return out
}

// The matrix says, for every route with a line in the table of rights, which ready roles open it: given on everything,
// on the event of the request, on the module of the request, and at the event that owns the module of the request.
// "2fa" marks the routes where full access waits for a second factor. A role given on another event or module opens
// nothing, and nobody without a grant passes.
func TestRouteRightsMatrix(t *testing.T) {
	here := target{event: matrixEvent, module: matrixModule}
	var lines []string
	for _, s := range listedRoutes(t) {
		need, _ := routerights.Of(s.method, s.path)
		id := s.method + " " + strings.TrimPrefix(s.path, "/api")
		kind := s.decl.Scope.Kind()
		oneModule := kind == "object" && strings.Contains(s.path, "/:id")
		columns := map[string][]string{}
		for _, r := range rights.ReadyRoles() {
			g := grantOf(r)
			switch r.Kind {
			case rights.KindPlatform:
				if admit(t, s, onAll(g), matrixWithFactor, here) == routerights.Admitted {
					columns["all"] = append(columns["all"], r.Key)
				}
			case rights.KindEvent:
				own := rights.Grants{Events: map[uuid.UUID][]rights.Grant{matrixEvent: {g}}}
				if admit(t, s, own, matrixWithFactor, here) == routerights.Admitted {
					columns["event"] = append(columns["event"], r.Key)
				}
				if oneModule && admit(t, s, own, matrixWithFactor, target{matrixEvent, matrixOwnedModule}) == routerights.Admitted {
					columns["event-module"] = append(columns["event-module"], r.Key)
				}
				elsewhere := rights.Grants{Events: map[uuid.UUID][]rights.Grant{matrixOtherEvent: {g}}}
				if kind == "event" && admit(t, s, elsewhere, matrixWithFactor, here) != routerights.Refused {
					t.Errorf("%s: %s of another event opens it", id, r.Key)
				}
			case rights.KindModule:
				own := rights.Grants{Modules: map[uuid.UUID][]rights.Grant{matrixModule: {g}}}
				if admit(t, s, own, matrixWithFactor, here) == routerights.Admitted {
					columns["module"] = append(columns["module"], r.Key)
				}
				if oneModule && admit(t, s, own, matrixWithFactor, target{matrixEvent, matrixOtherModule}) != routerights.Refused {
					t.Errorf("%s: %s of another module opens it", id, r.Key)
				}
			}
		}
		if got := admit(t, s, rights.Grants{}, matrixWithFactor, here); got != routerights.Refused {
			t.Errorf("%s: nobody is answered %d", id, got)
		}
		line := id + " | " + needText(need)
		for _, c := range []string{"all", "event", "module", "event-module"} {
			slices.Sort(columns[c])
			if len(columns[c]) > 0 {
				line += " | " + c + ": " + strings.Join(columns[c], ",")
			}
		}
		if admit(t, s, onAll(rights.Grant{Full: true}), matrixNoFactor, here) == routerights.SecondFactorNeeded {
			line += " | 2fa"
		}
		lines = append(lines, line)
	}
	got := strings.Join(lines, "\n") + "\n"
	if *updateGolden {
		if err := os.WriteFile(rightsMatrixPath, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(rightsMatrixPath)
	if err != nil {
		t.Fatalf("read %s: %v (run with -update to create it)", rightsMatrixPath, err)
	}
	if string(want) == got {
		return
	}
	wanted := map[string]bool{}
	for _, l := range strings.Split(string(want), "\n") {
		wanted[l] = true
	}
	for _, l := range lines {
		if !wanted[l] {
			t.Errorf("changed who may: %s", l)
		}
		delete(wanted, l)
	}
	for l := range wanted {
		if l != "" {
			t.Errorf("gone: %s", l)
		}
	}
}

func needText(n routerights.Need) string {
	var parts []string
	for _, r := range n.All {
		parts = append(parts, string(r))
	}
	if len(n.Any) > 0 {
		any := make([]string, len(n.Any))
		for i, r := range n.Any {
			any[i] = string(r)
		}
		parts = append(parts, strings.Join(any, " or "))
	}
	return strings.Join(parts, " and ")
}

// withRequirements is the rights with everything they need to act.
func withRequirements(rs ...rights.Right) []rights.Right {
	set := rights.NewSet()
	var add func(r rights.Right)
	add = func(r rights.Right) {
		if set.Has(r) {
			return
		}
		set.Add(r)
		spec, _ := rights.Lookup(r)
		for _, req := range spec.Requires {
			add(req)
		}
	}
	for _, r := range rs {
		add(r)
	}
	return set.List()
}

// For every route: the rights it needs open it, and every other right of the platform together does not.
func TestEveryRouteOpensOnlyToItsRights(t *testing.T) {
	here := target{event: matrixEvent, module: matrixModule}
	for _, s := range listedRoutes(t) {
		need, _ := routerights.Of(s.method, s.path)
		id := s.method + " " + strings.TrimPrefix(s.path, "/api")

		ways := [][]rights.Right{need.All}
		if len(need.Any) > 0 {
			ways = nil
			for _, r := range need.Any {
				ways = append(ways, append(slices.Clone(need.All), r))
			}
		}
		for _, way := range ways {
			held := onAll(rights.Grant{Rights: withRequirements(way...)})
			if got := admit(t, s, held, matrixWithFactor, here); got != routerights.Admitted {
				t.Errorf("%s: %v does not open it (%d)", id, way, got)
			}
		}

		without := []([]rights.Right){}
		for _, r := range need.All {
			without = append(without, []rights.Right{r})
		}
		if len(need.Any) > 0 {
			without = append(without, need.Any)
		}
		for _, missing := range without {
			var rest []rights.Right
			for _, r := range rights.AllRights().List() {
				if !slices.Contains(missing, r) {
					rest = append(rest, r)
				}
			}
			if got := admit(t, s, onAll(rights.Grant{Rights: rest}), matrixWithFactor, here); got != routerights.Refused {
				t.Error(fmt.Sprintf("%s: opens without %v (%d)", id, missing, got))
			}
		}
	}
}
