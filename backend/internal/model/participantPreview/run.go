// Package participantPreviewModel owns progress separate from competition attempts.
package participantPreviewModel

import (
	"time"

	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	"github.com/gofrs/uuid"
)

type Selection struct {
	ID                uuid.UUID
	ExerciseVersionID uuid.UUID
	VariantID         uuid.UUID
}
type Run struct {
	ID, EventID, UserID, SelectionID uuid.UUID
	DeployID                         uuid.NullUUID
	CreatedAt, ExpiresAt             time.Time
	// Starting marks the claim of a laboratory that is being deployed: the row holds the place while no transaction
	// does. ExpiresAt is then the end of the claim, so a start that never came back frees the place by itself.
	Starting        bool                            `json:"starting,omitempty"`
	Attempts        map[string]int                  `json:"attempts"`
	CorrectAttempts map[string]int                  `json:"correct_attempts"`
	Flags           map[string]string               `json:"flags"`
	Solved          map[string]time.Time            `json:"solved"`
	Hints           map[string]map[string]time.Time `json:"hints"`
	// The rest makes the demonstration answer as for a team: the last answer of a task, the moments of the late answers
	// (the pause between answers), the price paid for each opened hint and the theory tasks read.
	Answers  map[string]Answer           `json:"answers,omitempty"`
	Recent   map[string][]time.Time      `json:"recent,omitempty"`
	HintPaid map[string]map[string]int32 `json:"hint_paid,omitempty"`
	Read     map[string]bool             `json:"read,omitempty"`
}

// Answer is the newest answer given to a task in the run.
type Answer struct {
	Value   string    `json:"value"`
	Correct bool      `json:"correct"`
	At      time.Time `json:"at"`
}

// Wrong is the number of wrong answers given to the task.
func (r *Run) Wrong(task uuid.UUID) int64 {
	return int64(r.Attempts[task.String()] - r.CorrectAttempts[task.String()])
}

// Allow refuses an answer by the same pauses as the answers of a team: per task and over all tasks of the run.
func (r *Run) Allow(task uuid.UUID, now time.Time) error {
	if err := within(challengeAttempt.ChallengeRateLimit, r.Recent[task.String()], now); err != nil {
		return err
	}
	var all []time.Time
	for _, moments := range r.Recent {
		all = append(all, moments...)
	}
	return within(challengeAttempt.TeamRateLimit, all, now)
}

func within(limit challengeAttempt.RateLimit, moments []time.Time, now time.Time) error {
	since := limit.Since(now)
	count, oldest := int64(0), now
	for _, at := range moments {
		if at.After(since) {
			count++
			if at.Before(oldest) {
				oldest = at
			}
		}
	}
	return limit.Check(count, oldest, now)
}

// Remember records an answer that was taken: the attempt, its text and its moment.
func (r *Run) Remember(task uuid.UUID, value string, correct bool, now time.Time) {
	r.RecordAttempt(task, correct)
	if r.Answers == nil {
		r.Answers = map[string]Answer{}
	}
	r.Answers[task.String()] = Answer{Value: value, Correct: correct, At: now}
	if r.Recent == nil {
		r.Recent = map[string][]time.Time{}
	}
	moments := append(r.Recent[task.String()], now)
	if keep := int(challengeAttempt.TeamRateLimit.Attempts); len(moments) > keep {
		moments = moments[len(moments)-keep:]
	}
	r.Recent[task.String()] = moments
}

// PayHint keeps the price of an opened hint; opening it again changes nothing.
func (r *Run) PayHint(task, hint uuid.UUID, cost int32) {
	if r.HintPaid == nil {
		r.HintPaid = map[string]map[string]int32{}
	}
	if r.HintPaid[task.String()] == nil {
		r.HintPaid[task.String()] = map[string]int32{}
	}
	if _, ok := r.HintPaid[task.String()][hint.String()]; !ok {
		r.HintPaid[task.String()][hint.String()] = cost
	}
}

// HintTotal is what the opened hints of the task cost.
func (r *Run) HintTotal(task uuid.UUID) (total int32) {
	for _, cost := range r.HintPaid[task.String()] {
		total += cost
	}
	return total
}

// MarkRead records that the theory task was read.
func (r *Run) MarkRead(task uuid.UUID) {
	if r.Read == nil {
		r.Read = map[string]bool{}
	}
	r.Read[task.String()] = true
}

func NewRun(event, user, selection uuid.UUID, now time.Time) Run {
	return Run{ID: uuid.Must(uuid.NewV7()), EventID: event, UserID: user, SelectionID: selection, CreatedAt: now, ExpiresAt: now.Add(2 * time.Hour), Flags: map[string]string{}, Solved: map[string]time.Time{}, Hints: map[string]map[string]time.Time{}}
}
func (r *Run) Check(task uuid.UUID, flag string, now time.Time) (bool, bool) {
	return r.CheckWith(
		task,
		now,
		func(expected string) bool { return challengeAttempt.FlagMatches(expected, flag) },
	)
}

// CheckWith is Check with the compare given by the caller (a text answer has options).
func (r *Run) CheckWith(
	task uuid.UUID,
	now time.Time,
	matches func(expected string) bool,
) (bool, bool) {
	expected, ok := r.Flags[task.String()]
	if !ok || !r.ExpiresAt.After(now) || !matches(expected) {
		return false, false
	}
	return true, r.MarkSolved(task, now)
}
func (r *Run) MarkSolved(task uuid.UUID, now time.Time) bool {
	if r.Solved == nil {
		r.Solved = map[string]time.Time{}
	}
	if _, ok := r.Solved[task.String()]; ok {
		return false
	}
	r.Solved[task.String()] = now
	return true
}
func (r *Run) UnlockHint(task, hint uuid.UUID, now time.Time) {
	if r.Hints == nil {
		r.Hints = map[string]map[string]time.Time{}
	}
	if r.Hints[task.String()] == nil {
		r.Hints[task.String()] = map[string]time.Time{}
	}
	if _, ok := r.Hints[task.String()][hint.String()]; !ok {
		r.Hints[task.String()][hint.String()] = now
	}
}

func (r *Run) RecordAttempt(task uuid.UUID, correct bool) {
	if r.Attempts == nil {
		r.Attempts = map[string]int{}
	}
	if r.CorrectAttempts == nil {
		r.CorrectAttempts = map[string]int{}
	}
	r.Attempts[task.String()]++
	if correct {
		r.CorrectAttempts[task.String()]++
	}
}
