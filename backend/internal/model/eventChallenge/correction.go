package eventChallengeModel

import (
	"net/http"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// CorrectionKind is what an organizer did to a question that turned out broken. Corrections are appended to a log and never
// edited; an undo is one more entry that points at the one it undoes.
type CorrectionKind int16

const (
	// CorrectionAnswerAdded: one more answer is accepted for the question, from the start (earlier answers are judged again).
	CorrectionAnswerAdded CorrectionKind = 1
	// CorrectionWithdrawn: the question is taken out; solvers keep their points or nobody has any.
	CorrectionWithdrawn CorrectionKind = 2
	// CorrectionUndone: the correction UndoesID is undone.
	CorrectionUndone CorrectionKind = 3
)

// WithdrawMode says what a withdrawn question does to the points of those who solved it.
type WithdrawMode int16

const (
	// WithdrawKeep: the solvers keep the points they had when it was withdrawn.
	WithdrawKeep WithdrawMode = 1
	// WithdrawVoid: nobody has points for it (its answer leaked).
	WithdrawVoid WithdrawMode = 2
)

// Valid reports a known mode.
func (m WithdrawMode) Valid() bool { return m == WithdrawKeep || m == WithdrawVoid }

// Correction is one entry of the log.
type Correction struct {
	ID               uuid.UUID
	EventID          uuid.UUID
	EventChallengeID uuid.UUID
	Kind             CorrectionKind
	// Answer is the value accepted too (CorrectionAnswerAdded).
	Answer string
	// Mode is the fate of the points (CorrectionWithdrawn).
	Mode WithdrawMode
	// UndoesID is the correction this one undoes (CorrectionUndone).
	UndoesID  uuid.UUID
	Reason    string
	CreatedBy uuid.UUID
	CreatedAt time.Time
	// Standing: the correction has not been undone (an undo itself never stands).
	Standing bool
}

// MaxCorrectionAnswerBytes bounds an accepted value, like a submitted answer.
const MaxCorrectionAnswerBytes = 4096

// MaxCorrectionReasonRunes bounds the reason that is logged.
const MaxCorrectionReasonRunes = 1000

// ValidateReason checks the reason an organizer must give: not empty, not too long.
func ValidateReason(reason string) error {
	trimmed := strings.TrimSpace(reason)
	if trimmed == "" || len([]rune(trimmed)) > MaxCorrectionReasonRunes {
		return ErrCorrectionReasonInvalid.Err()
	}
	return nil
}

var (
	// ErrCorrectionReasonInvalid: a correction needs a reason.
	ErrCorrectionReasonInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("A correction needs a reason").WithDetailCode(61)
	// ErrCorrectionAnswerInvalid: the accepted answer is empty or too long, or the set is not one of the variant's items.
	ErrCorrectionAnswerInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("The answer to accept is empty, too long or does not fit the question").WithDetailCode(62)
	// ErrCorrectionNotApplicable: the question cannot be corrected this way (it is not checked by an answer the same for
	// every team, it is withdrawn, or the answer is accepted already).
	ErrCorrectionNotApplicable = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("This correction does not apply to the task").WithDetailCode(63)
	// ErrCorrectionChanged: the results moved since the organizer looked at the preview; he looks again.
	ErrCorrectionChanged = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
				WithMessage("The results changed since the preview, look at it again").WithDetailCode(64)
	// ErrCorrectionPreviewBusy: another preview of this event is running; one at a time (HTTP 429, Retry-After).
	ErrCorrectionPreviewBusy = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Another preview of corrections of this event is running, try again in a moment").WithDetailCode(70).
					WithHTTPCode(http.StatusTooManyRequests)
	// ErrCorrectionPreviewTooSlow: the preview did not finish in its time (HTTP 429, Retry-After); the database was not held.
	ErrCorrectionPreviewTooSlow = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("The preview takes too long, try again later").WithDetailCode(71).
					WithHTTPCode(http.StatusTooManyRequests)
	// ErrCorrectionNotFound: no such correction in the event.
	ErrCorrectionNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
				WithMessage("Correction not found").WithDetailCode(65)
	// ErrQuestionWithdrawn: the question was withdrawn; it takes no answers and no hints.
	ErrQuestionWithdrawn = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
				WithMessage("This task was withdrawn").WithDetailCode(66)
	// ErrWithdrawModeInvalid: a withdrawal says whether solvers keep their points or nobody has them.
	ErrWithdrawModeInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
				WithMessage("Say whether the solvers keep their points or nobody has them").WithDetailCode(67)
)
