package eventFormModel

import (
	"errors"
	"strings"
	"time"
)

// Review says who accepts an answer of a delivery: nobody (it counts at once) or an organizer.
type Review string

const (
	ReviewAuto      Review = "auto"
	ReviewOrganiser Review = "organiser"
)

func (r Review) Valid() bool { return r == ReviewAuto || r == ReviewOrganiser }

// State is where a delivery stands for one person.
type State string

const (
	StatePending   State = "pending"
	StateSubmitted State = "submitted" // answered, waits for the organizer
	StateAccepted  State = "accepted"
	StateReturned  State = "returned" // sent back with a reason: to be answered again
	StateWaived    State = "waived"   // the organizer let the person off, with a reason
	StateDeclined  State = "declined" // a valid refusal (a consent): not used by a form yet
)

// Done says the delivery holds nothing back any more.
func (s State) Done() bool { return s == StateAccepted || s == StateWaived || s == StateDeclined }

var (
	// ErrRequirementLocked: the answer waits for a check or is settled; it is not changed from the person's side.
	ErrRequirementLocked = errors.New("the answer is already given and is not changed now")
	// ErrRequirementTransition: the organizer's action does not fit the state of the delivery.
	ErrRequirementTransition = errors.New("the action does not fit the state of the delivery")
	// ErrRequirementReasonRequired: returning and waiving need a reason.
	ErrRequirementReasonRequired = errors.New("a reason is required")
)

// MaxReasonLength bounds a reason typed by an organizer.
const MaxReasonLength = 1000

// OnSubmit is the state after the person sends an answer. With no check every answer is accepted (and a later edit of a
// settled one keeps its state); a check turns it into "submitted", and only a pending or returned delivery may be sent.
func OnSubmit(from State, review Review) (State, error) {
	if review == ReviewOrganiser {
		if from == StatePending || from == StateReturned {
			return StateSubmitted, nil
		}
		return from, ErrRequirementLocked
	}
	if from == StatePending || from == StateReturned || from == StateSubmitted {
		return StateAccepted, nil
	}
	return from, nil
}

// OnAccept: only an answer that waits for a check is accepted.
func OnAccept(from State) (State, error) {
	if from != StateSubmitted {
		return from, ErrRequirementTransition
	}
	return StateAccepted, nil
}

// OnReturn sends an answer back; it needs a reason (cleaned by CleanReason).
func OnReturn(from State) (State, error) {
	if from != StateSubmitted {
		return from, ErrRequirementTransition
	}
	return StateReturned, nil
}

// OnWaive lets a person off what is still open.
func OnWaive(from State) (State, error) {
	if from == StatePending || from == StateSubmitted || from == StateReturned {
		return StateWaived, nil
	}
	return from, ErrRequirementTransition
}

// CleanReason trims a reason and checks it is there and not too long.
func CleanReason(reason string) (string, error) {
	cleaned := strings.TrimSpace(reason)
	if cleaned == "" {
		return "", ErrRequirementReasonRequired
	}
	if len([]rune(cleaned)) > MaxReasonLength {
		return "", errors.New("the reason is too long")
	}
	return cleaned, nil
}

// AfterDeadline is what follows the deadline of a requirement.
type AfterDeadline string

const (
	// AfterDeadlineMark: the delivery is only marked overdue; its gates hold from the start, as without a deadline.
	AfterDeadlineMark AfterDeadline = "mark"
	// AfterDeadlineBlock: the gates start to hold at the deadline, not before.
	AfterDeadlineBlock AfterDeadline = "block"
)

func (a AfterDeadline) Valid() bool { return a == AfterDeadlineMark || a == AfterDeadlineBlock }

// BlocksNow says an open delivery holds back what its gates name at now. A requirement the organizer has not switched on
// holds nothing; one that blocks at its deadline holds from then on.
func BlocksNow(blocksEnabled bool, deadline *time.Time, after AfterDeadline, now time.Time) bool {
	if !blocksEnabled {
		return false
	}
	if after == AfterDeadlineBlock {
		return deadline != nil && !now.Before(*deadline)
	}
	return true
}

// Overdue says a delivery that is still open is past its deadline.
func Overdue(deadline *time.Time, done bool, now time.Time) bool {
	return !done && deadline != nil && !now.Before(*deadline)
}

// CheckImpact compares the count the organizer saw with the count now: a requirement is switched on only for the people the
// organizer was told about.
func CheckImpact(expected, current int) error {
	if expected != current {
		return ErrRequirementImpactChanged
	}
	return nil
}

// ErrRequirementImpactChanged: the number of people a requirement would stop is not the one the organizer saw.
var ErrRequirementImpactChanged = errors.New("the number of people it would stop has changed")
