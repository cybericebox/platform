package exerciseModel

// Fit is one of the two marks of a module, computed from its published version, from the draft while it was never
// published (exercise_version_fit in the database). A module that is neither carries no mark.
type Fit string

const (
	// FitCompetition: every practice task is answered by a flag, and there is at least one.
	FitCompetition Fit = "competition"
	// FitNotForEvents: a task is checked by the state of the lab.
	FitNotForEvents Fit = "not_for_events"
)

// Valid reports a known mark.
func (f Fit) Valid() bool { return f == FitCompetition || f == FitNotForEvents }
