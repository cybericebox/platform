// Package challengeAttempt owns an immutable submitted answer.
package challengeAttempt

import (
	"strings"
	"time"

	"github.com/gofrs/uuid"
)

type Attempt struct {
	ID, EventID, EventTeamID, TeamChallengeID, UserID uuid.UUID
	Answer                                            string
	Correct                                           bool
	ReceivedAt, CreatedAt                             time.Time
	// Reviewed marks an answer to a question a person reviews (the verdict is a manual decision, or the answer was accepted
	// at once); the queue of the reviewer lists these.
	Reviewed bool
	// Credit is the share of the task's value the answer earned when it was judged, in thousandths.
	Credit int16
	// IP is the client's public address (clientip.Public), or "". Never shown to event staff.
	IP string
}

// MaxAnswerBytes is the longest answer to a question whose answer is a flag (FLAG_ANSWER_MAX_BYTES, set once at start).
var MaxAnswerBytes = 512

// MaxTextAnswerBytes is the longest answer to a question whose answer is a text, checked by value or by a person
// (TEXT_ANSWER_MAX_BYTES, set once at start). It is never below MaxAnswerBytes.
var MaxTextAnswerBytes = 8192

// AnswerLimit is the longest answer in bytes the kind of the question takes: the page shows it and CheckAnswerLength holds it.
func AnswerLimit(text bool) int {
	if text {
		return max(MaxTextAnswerBytes, MaxAnswerBytes)
	}
	return MaxAnswerBytes
}

// CheckAnswerLength refuses an answer longer than its kind of question takes.
func CheckAnswerLength(answer string, text bool) error {
	if len(answer) > AnswerLimit(text) {
		return ErrAnswerTooLong.Err()
	}
	return nil
}

// New captures the request-arrival timestamp supplied by the transport layer;
// it must not be replaced by a later database or worker timestamp.
func New(eventID, teamID, teamChallengeID, userID uuid.UUID, answer string, correct bool, receivedAt time.Time) (Attempt, error) {
	answer = strings.TrimSpace(answer)
	// What the kind of the question takes is checked where the question is known; here nothing longer than the longest limit is stored.
	if err := CheckAnswerLength(answer, true); err != nil {
		return Attempt{}, err
	}
	if eventID == uuid.Nil || teamID == uuid.Nil || teamChallengeID == uuid.Nil || userID == uuid.Nil || answer == "" || receivedAt.IsZero() {
		return Attempt{}, ErrAttemptInvalid.Err()
	}
	credit := int16(0)
	if correct {
		credit = 1000
	}
	return Attempt{Credit: credit, ID: uuid.Must(uuid.NewV7()), EventID: eventID, EventTeamID: teamID, TeamChallengeID: teamChallengeID, UserID: userID, Answer: answer, Correct: correct, ReceivedAt: receivedAt, CreatedAt: time.Now()}, nil
}
