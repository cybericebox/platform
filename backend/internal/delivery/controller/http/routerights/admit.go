package routerights

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// Checker is what the admission asks of rights.Checker.
type Checker interface {
	Access(ctx context.Context, userID uuid.UUID, o rights.Object) (rights.Access, error)
	Scopes(ctx context.Context, userID uuid.UUID, r rights.Right) (rights.Scopes, error)
}

// Objects finds what the objects of a path belong to.
type Objects interface {
	// ModuleOwner is the event that owns the module; uuid.Nil for a catalog module and for one that does not exist.
	ModuleOwner(ctx context.Context, moduleID uuid.UUID) (uuid.UUID, error)
	// FileModules are the modules whose versions hold the file.
	FileModules(ctx context.Context, fileID uuid.UUID) ([]uuid.UUID, error)
}

// Request is what the admission of one request looks at.
type Request struct {
	UserID uuid.UUID
	Method string
	// Path is the mounted path of the route.
	Path string
	Decl authz.Decl
	// Param reads a path parameter.
	Param func(name string) string
	// Tenant is the event of the site the request came from, for the routes of the tenant scope.
	Tenant uuid.UUID
}

// Verdict is the answer of the admission.
type Verdict uint8

const (
	// Refused: the caller does not hold what the route needs. When the declaration has a relation, the use case of the
	// route may still admit them through it.
	Refused Verdict = iota
	// Admitted: the rights of the caller open the route.
	Admitted
	// SecondFactorNeeded: the caller holds what the route needs, but it sleeps until they add a second factor.
	SecondFactorNeeded
)

// Admit says what the rights of a caller answer on a route. listed is false for a route without a line in the table:
// its declaration alone (a session, a relation, a public flow) says who passes. by is the right that opened the route
// (of alternatives, the one the caller holds), empty unless the verdict is Admitted.
func Admit(
	ctx context.Context,
	c Checker,
	o Objects,
	r Request,
) (v Verdict, by rights.Right, listed bool, err error) {
	need, listed := Of(r.Method, r.Path)
	if !listed {
		return Refused, "", false, nil
	}
	objects, anywhere, err := objectsOf(ctx, o, r)
	if err != nil {
		return Refused, "", true, err
	}
	// holds answers one right: held and awake on one of the objects (or somewhere), or held and asleep.
	holds := func(right rights.Right) (Verdict, error) {
		if anywhere {
			s, err := c.Scopes(ctx, r.UserID, right)
			switch {
			case errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()):
				return SecondFactorNeeded, nil
			case err != nil:
				return Refused, err
			case s.All || len(s.Events) > 0 || len(s.Modules) > 0:
				return Admitted, nil
			}
			return Refused, nil
		}
		out := Refused
		for _, object := range objects {
			access, err := c.Access(ctx, r.UserID, object)
			if err != nil {
				return Refused, err
			}
			if access.Active.Has(right) {
				return Admitted, nil
			}
			if access.Inactive.Has(right) {
				out = SecondFactorNeeded
			}
		}
		return out, nil
	}

	verdict := Admitted
	for _, right := range need.All {
		got, err := holds(right)
		if err != nil || got == Refused {
			return Refused, "", true, err
		}
		if got == SecondFactorNeeded {
			verdict = SecondFactorNeeded
		}
	}
	if len(need.Any) == 0 {
		if verdict == Admitted && len(need.All) > 0 {
			by = need.All[0]
		}
		return verdict, by, true, nil
	}
	best := Refused
	for _, right := range need.Any {
		got, err := holds(right)
		switch {
		case err != nil:
			return Refused, "", true, err
		case got == Admitted:
			if verdict == Admitted {
				by = right
			}
			return verdict, by, true, nil
		case got == SecondFactorNeeded:
			best = SecondFactorNeeded
		}
	}
	return best, "", true, nil
}

// objectsOf resolves what the scope of the declaration addresses. anywhere is true when the route names no single
// object (a listing, a bulk action, an upload): the right has to be held somewhere, and the use case checks every
// object it touches. No object at all refuses the request.
func objectsOf(ctx context.Context, o Objects, r Request) (objects []rights.Object, anywhere bool, err error) {
	id := func(name string) uuid.UUID {
		out, _ := uuid.FromString(r.Param(name))
		return out
	}
	switch kind := r.Decl.Scope.Kind(); kind {
	case "platform", "self", "public":
		return []rights.Object{rights.All()}, false, nil
	case "catalog":
		return nil, true, nil
	case "event", "own-team":
		if event := id(r.Decl.Scope.Param()); event != uuid.Nil {
			return []rights.Object{rights.Event(event)}, false, nil
		}
		return nil, false, nil
	case "tenant":
		if r.Tenant != uuid.Nil {
			return []rights.Object{rights.Event(r.Tenant)}, false, nil
		}
		// The event of the site is resolved behind the admission: the right is held somewhere, and the use case checks
		// it at that event.
		return nil, true, nil
	case "object":
		switch r.Decl.Scope {
		case authz.SourceObject("exercise"):
			if r.Param("id") == "" {
				return nil, true, nil
			}
			module := id("id")
			if module == uuid.Nil {
				return nil, false, nil
			}
			owner, err := o.ModuleOwner(ctx, module)
			if err != nil {
				return nil, false, err
			}
			return []rights.Object{rights.Module(module, owner)}, false, nil
		case authz.SourceObject("file"):
			file := id("fileID")
			if file == uuid.Nil {
				return nil, false, nil
			}
			modules, err := o.FileModules(ctx, file)
			if err != nil {
				return nil, false, err
			}
			// A file that is in no version yet is reached by a grant on everything, or by its owner.
			objects = []rights.Object{rights.All()}
			for _, module := range slices.Compact(modules) {
				owner, err := o.ModuleOwner(ctx, module)
				if err != nil {
					return nil, false, err
				}
				objects = append(objects, rights.Module(module, owner))
			}
			return objects, false, nil
		}
	}
	return nil, false, fmt.Errorf("routerights: no resolver for the scope %s of %s %s", r.Decl.Scope, r.Method, r.Path)
}
