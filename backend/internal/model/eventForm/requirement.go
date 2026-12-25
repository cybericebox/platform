package eventFormModel

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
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

// KeepSensitive checks a new version of a form or of the team fields: a question that was sensitive in an earlier version is
// still sensitive in this one (the mark is only added, so an old answer is never shown or kept the way a plain one is).
// Removing the question is allowed; its old answers stay under the mark of the earlier version.
func KeepSensitive(previous map[string]bool, next eventContentModel.Document) error {
	for _, block := range next.Blocks {
		if block.Type == eventContentModel.BlockField && previous[block.Key] && !block.Sensitive {
			return fmt.Errorf("the question %q was sensitive and stays so: its answers are kept as sensitive data", block.Key)
		}
	}
	return nil
}

// FileNeedsReview says a form that asks a file must be checked by an organizer: a document nobody looks at is not collected.
func FileNeedsReview(f Form, review Review) error {
	if len(f.FileFields()) > 0 && review != ReviewOrganiser {
		return errors.New("a form with a file question is delivered only with a check by an organizer")
	}
	return nil
}

// SensitiveChange compares the sensitive questions of the team fields before and after a change: the questions that lost
// the mark and the questions that were removed. The first may not have answers (the mark is only added); the answers to the
// second go with the question.
func SensitiveChange(previous map[string]bool, next eventContentModel.Document) (unmarked, removed []string) {
	present := map[string]bool{}
	for _, block := range next.Blocks {
		if block.Type == eventContentModel.BlockField {
			present[block.Key] = block.Sensitive
		}
	}
	for key := range previous {
		sensitive, found := present[key]
		switch {
		case !found:
			removed = append(removed, key)
		case !sensitive:
			unmarked = append(unmarked, key)
		}
	}
	sort.Strings(unmarked)
	sort.Strings(removed)
	return unmarked, removed
}

// Subject is who a requirement is for.
type Subject string

const (
	SubjectPerson Subject = "person"
	SubjectTeam   Subject = "team"
)

func (s Subject) Valid() bool { return s == SubjectPerson || s == SubjectTeam }

// ForTeam says the requirement is of a team as a whole.
func (s Subject) ForTeam() bool { return s == SubjectTeam }

// Condition operators of AnswerCondition.
const (
	ConditionEquals    = "equals"
	ConditionNotEquals = "not_equals"
	ConditionPresent   = "present"
	ConditionAny       = "any"
)

// AnswerCondition is a condition on one registration answer: who a requirement is for "by an answer" (for example: the people
// whose answer to "age group" is "under 18").
type AnswerCondition struct {
	Key    string   `json:"key"`
	Op     string   `json:"op"`
	Value  any      `json:"value,omitempty"`
	Values []string `json:"values,omitempty"`
}

func (c AnswerCondition) Validate() error {
	if strings.TrimSpace(c.Key) == "" {
		return errors.New("the condition needs a question")
	}
	switch c.Op {
	case ConditionEquals, ConditionNotEquals:
		if _, ok := c.Value.(string); !ok {
			if _, isBool := c.Value.(bool); !isBool {
				return errors.New("the condition needs a text or a yes/no value")
			}
		}
	case ConditionPresent:
	case ConditionAny:
		if len(c.Values) == 0 {
			return errors.New("the condition needs values")
		}
	default:
		return fmt.Errorf("unsupported condition %q", c.Op)
	}
	return nil
}

// Matches says the answers meet the condition. A person who has not answered the question meets "not_equals" and not "equals".
func (c AnswerCondition) Matches(answers map[string]any) bool {
	value, answered := answers[c.Key]
	filled := answered && value != nil && value != "" && value != false
	switch c.Op {
	case ConditionPresent:
		return filled == (c.Value != false)
	case ConditionEquals:
		return answered && sameAnswer(value, c.Value)
	case ConditionNotEquals:
		return !answered || !sameAnswer(value, c.Value)
	case ConditionAny:
		if !answered {
			return false
		}
		switch typed := value.(type) {
		case string:
			return contains(c.Values, typed)
		case []any:
			for _, item := range typed {
				if text, ok := item.(string); ok && contains(c.Values, text) {
					return true
				}
			}
		}
	}
	return false
}

func sameAnswer(answer, want any) bool {
	switch typed := want.(type) {
	case string:
		text, ok := answer.(string)
		return ok && strings.EqualFold(strings.TrimSpace(text), strings.TrimSpace(typed))
	case bool:
		flag, ok := answer.(bool)
		return ok && flag == typed
	}
	return false
}
