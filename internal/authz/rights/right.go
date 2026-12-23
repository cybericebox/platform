// Package rights is the access model: a right is an action or an aspect on one object or on all of them. Rights are
// fixed here; roles are data (named sets of rights) given to people and groups.
package rights

import "slices"

// Right names one action or aspect.
type Right string

// Class is the kind of object a right is about.
type Class uint8

const (
	ClassPlatform Class = iota + 1
	ClassEvent
	ClassModule
)

// Reveals is what a right shows that is otherwise hidden.
type Reveals uint8

const (
	RevealsFlags Reveals = 1 << iota
	RevealsAnswers
	// RevealsPersonal is full e-mail addresses, contacts, answers of forms and IP addresses; names and team lists
	// are not personal data here.
	RevealsPersonal
	RevealsSecrets
)

// Traits are what makes a right risky besides what it reveals.
type Traits uint8

const (
	// Destroys changes or removes something that cannot simply be changed back.
	Destroys Traits = 1 << iota
	// Gives hands rights to somebody, or takes them.
	Gives
	// Exports takes data out of the platform.
	Exports
	// Configures changes the settings or the infrastructure of the platform.
	Configures
)

// Spec is one entry of the catalogue.
type Spec struct {
	Right Right
	Class Class
	// AllOnly: the right is about no single object, so only a grant on all objects holds it.
	AllOnly bool
	// Requires are the rights without which this one does nothing.
	Requires    []Right
	Reveals     Reveals
	Traits      Traits
	Description string
}

// Dangerous reports that holding the right calls for a second factor.
func (s Spec) Dangerous() bool { return s.Reveals != 0 || s.Traits != 0 }

// SecondFactorRequired is the one place that says which grants make a second factor mandatory: a dangerous right held
// on all objects. For a grant on one event or one module the second factor is offered, not forced.
func SecondFactorRequired(r Right, onAll bool) bool {
	s, ok := Lookup(r)
	return ok && onAll && s.Dangerous()
}

var byRight = func() map[Right]Spec {
	m := make(map[Right]Spec, len(catalogue))
	for _, s := range catalogue {
		m[s.Right] = s
	}
	return m
}()

// Lookup returns the catalogue entry of a right.
func Lookup(r Right) (Spec, bool) {
	s, ok := byRight[r]
	return s, ok
}

// Catalogue returns every entry, in the order of the catalogue.
func Catalogue() []Spec {
	out := slices.Clone(catalogue)
	for i := range out {
		out[i].Requires = slices.Clone(out[i].Requires)
	}
	return out
}
