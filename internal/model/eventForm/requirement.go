package eventFormModel

import (
	"errors"
	"strings"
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
