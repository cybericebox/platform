package exerciseModel

// Fit is what a module fits, computed from its published version (exercise_version_fit in the database).
type Fit string

const (
	// FitCompetition: every practice task is answered by a flag, and there is at least one.
	FitCompetition Fit = "competition"
	// FitMixed: some practice task is answered otherwise, or there is none.
	FitMixed Fit = "mixed"
	// FitNotForEvents: a task is checked by the state of the lab.
	FitNotForEvents Fit = "not_for_events"
)

// Valid reports a known fit.
func (f Fit) Valid() bool { return f == FitCompetition || f == FitMixed || f == FitNotForEvents }
