package exerciseModel

import (
	"errors"
	"iter"

	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// The checks of this package are written once, as a run over everything they look at. A Validate function returns the
// first failure of the run; a caller that wants every one of them (a checker of a document) iterates over them.

// failures passes each failure of a run to the consumer, until it wants no more.
type failures struct {
	yield   func(error) bool
	stopped bool
	// count is how many failures were met: a rule that only makes sense on sound input is skipped when it grew.
	count int
}

func (f *failures) add(failure error) {
	if failure == nil {
		return
	}
	f.count++
	if !f.stopped && !f.yield(failure) {
		f.stopped = true
	}
}

// inVariant is f for the failures of the variant at that 1-based position: each one names it.
func (f *failures) inVariant(number int) *failures {
	return &failures{yield: func(failure error) bool {
		f.add(InVariant(failure, number))
		return !f.stopped
	}}
}

// sameFailure reports whether two failures of one item have the same code.
func sameFailure(a, b error) bool {
	var first, second appErr.Error
	return errors.As(a, &first) && errors.As(b, &second) && first.Equal(second)
}

func every(run func(*failures)) iter.Seq[error] {
	return func(yield func(error) bool) { run(&failures{yield: yield}) }
}

func firstFailure(run func(*failures)) error {
	for failure := range every(run) {
		return failure
	}
	return nil
}
