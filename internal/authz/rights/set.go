package rights

// Set is a set of rights.
type Set map[Right]struct{}

// NewSet builds a set of the rights given.
func NewSet(rs ...Right) Set {
	s := make(Set, len(rs))
	s.Add(rs...)
	return s
}

// AllRights is every right of the catalogue: what the built-in role of full access holds, new rights included.
func AllRights() Set {
	s := make(Set, len(catalogue))
	for _, spec := range catalogue {
		s[spec.Right] = struct{}{}
	}
	return s
}

// Add puts the rights into the set.
func (s Set) Add(rs ...Right) {
	for _, r := range rs {
		s[r] = struct{}{}
	}
}

// Has reports whether the set holds the right.
func (s Set) Has(r Right) bool {
	_, ok := s[r]
	return ok
}

// List returns the rights of the set in the order of the catalogue.
func (s Set) List() []Right {
	out := make([]Right, 0, len(s))
	for _, spec := range catalogue {
		if s.Has(spec.Right) {
			out = append(out, spec.Right)
		}
	}
	return out
}

// Missing returns the rights of want that the set lacks: the delegation rule is that nobody gives, or puts into a
// role, a right they do not hold on the same object.
func (s Set) Missing(want Set) []Right {
	var out []Right
	for _, r := range want.List() {
		if !s.Has(r) {
			out = append(out, r)
		}
	}
	return out
}

// effective drops the rights whose required right of the same class is not held, until nothing changes, and the rights
// the catalogue does not know. A requirement of another class is about another object, so the use case checks it.
func (s Set) effective() Set {
	out := make(Set, len(s))
	for r := range s {
		if _, ok := byRight[r]; ok {
			out[r] = struct{}{}
		}
	}
	for changed := true; changed; {
		changed = false
		for r := range out {
			spec := byRight[r]
			for _, req := range spec.Requires {
				if byRight[req].Class == spec.Class && !out.Has(req) {
					delete(out, r)
					changed = true
					break
				}
			}
		}
	}
	return out
}
