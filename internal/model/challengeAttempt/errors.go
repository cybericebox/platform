package challengeAttempt

import (
	"net/http"

	"github.com/cybericebox/backend/internal/model"
	"github.com/cybericebox/backend/pkg/err"
)

// EventChallengeObjectCode is shared with eventChallenge, teamChallenge and
// eventChallengeGroup; attempts use 20+ — next free detail code: 40.

var ErrAttemptInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Challenge attempt data is invalid").WithDetailCode(20)

var ErrDecisionInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Challenge attempt decision is invalid").WithDetailCode(21)

// ErrDecisionReasonTooLong: the reason of a verdict is longer than MaxDecisionReasonRunes.
var ErrDecisionReasonTooLong = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Challenge attempt decision reason is too long").WithDetailCode(68)

var ErrDecisionReasonRequired = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Challenge attempt decision reason is required").WithDetailCode(22)

var ErrAttemptNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Challenge attempt not found").WithDetailCode(23)

var ErrIdempotencyKeyRequired = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Idempotency key is required").WithDetailCode(24)

var ErrIdempotencyKeyConflict = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Idempotency key was already used for a different request").WithDetailCode(25)

var ErrIdempotencyInProgress = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Idempotent request is still being processed").WithDetailCode(26)

var ErrAttemptCursorInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Solution attempt cursor is invalid").WithDetailCode(29)

// ErrNothingToAnnul: the team has no accepted attempt on the challenge.
var ErrNothingToAnnul = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("The team has no accepted solve of this challenge to annul").WithDetailCode(30)

// ErrAnswerTooLong: the submitted answer is longer than a flag can be (FLAG_ANSWER_MAX_BYTES). It is refused
// before anything is stored: attempts are kept and shown in the journal and the exports.
var ErrAnswerTooLong = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("The answer is too long").WithDetailCode(37)

// ErrAnswerInvalid: the chosen items do not answer the question (an unknown item, one used twice, or the wrong number
// of them). Nothing is stored and no attempt is spent.
var ErrAnswerInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("The chosen answer does not fit the question").WithDetailCode(42)

// ErrTooManyAttempts: the flag submission rate limit was hit (HTTP 429); the
// Retry-After header carries the wait in seconds.
var ErrTooManyAttempts = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Too many flag submissions, try again later").WithDetailCode(34).
	WithHTTPCode(http.StatusTooManyRequests)

// ErrAttemptLimitInvalid: a max-flag-attempts value is not a whole number from 1 to MaxAttemptLimit.
var ErrAttemptLimitInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("The maximum number of flag attempts is invalid").WithDetailCode(38)

// ErrAttemptAlreadyDecided: somebody else gave a verdict on the answer since the person looked at it (HTTP 409). The
// verdict is not overwritten; the public context names who gave it and when, and the person decides again after reading it.
var ErrAttemptAlreadyDecided = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("The answer has already been decided").WithDetailCode(60)

// ErrAttemptLimitReached: the team used all its wrong attempts on the task (HTTP 409). It is returned before any
// flag check, so the answer is neither compared nor stored.
var ErrAttemptLimitReached = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("No flag attempts left for this task").WithDetailCode(39)
