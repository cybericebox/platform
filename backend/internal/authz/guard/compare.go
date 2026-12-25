package guard

import (
	"context"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// The comparison of the move to one check: the gates still decide, a use case also asks this check and a difference is
// reported. Nothing here changes an answer.

// Disagreement is a use case that was reached while the check would have refused.
type Disagreement struct {
	Operation string
	// AnyOf are the rights of which one was needed, Target what they were asked on.
	AnyOf  []rights.Right
	Target string
	Kind   Kind
	Via    Via
	UserID uuid.UUID
	Name   string
	// Err is why the check could not say yes: a failed read or a sleeping right.
	Err error
}

// CompareTo switches the comparison on for the callers this guard builds; report receives each difference.
func (g *Guard) CompareTo(report func(Disagreement)) *Guard {
	g.report = report
	return g
}

// LogDisagreement is the report of a running server.
func LogDisagreement(d Disagreement) {
	rightNames := make([]string, len(d.AnyOf))
	for i, r := range d.AnyOf {
		rightNames[i] = string(r)
	}
	log.Warn().Err(d.Err).Str("operation", d.Operation).Strs("rights", rightNames).Str("target", d.Target).
		Str("via", string(d.Via)).Str("caller", d.Name).Str("user_id", d.UserID.String()).
		Msg("Access comparison: the use case was reached and its check would refuse")
}

// Observe asks the check what a use case is about to need and reports a refusal. target finds the object and is called
// only when the comparison is on for the caller of the context. A context without a caller has no comparison.
func Observe(ctx context.Context, operation string, anyOf []rights.Right,
	target func(context.Context) (rights.Object, string, error)) {
	c, ok := From(ctx)
	if !ok || c.guard == nil || c.guard.report == nil {
		return
	}
	d := Disagreement{Operation: operation, AnyOf: anyOf, Kind: c.kind, Via: c.via, UserID: c.userID, Name: c.name}
	on, name, err := target(ctx)
	if err != nil {
		// The object is not there or cannot be read: the use case says so itself.
		return
	}
	d.Target = name
	for _, r := range anyOf {
		ok, err := Can(ctx, r, on)
		if ok {
			return
		}
		if err != nil {
			d.Err = err
		}
	}
	c.guard.report(d)
}

// Comparing reports whether the comparison is on for the caller of the context.
func Comparing(ctx context.Context) bool {
	c, ok := From(ctx)
	return ok && c.guard != nil && c.guard.report != nil
}
