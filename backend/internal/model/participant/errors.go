package participantModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// ParticipantObjectCode — next free detail code: 38
var (
	ErrRegistrationClosed = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Registration is closed for this event").WithDetailCode(1)
	ErrRegistrationAfterStartForbidden = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
						WithMessage("Registration after the event has started is not allowed").WithDetailCode(2)
	ErrAlreadyParticipant = err.ErrObjectExists.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Already participating in this event").WithDetailCode(3)
	ErrParticipantNotFound = err.ErrObjectNotFound.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Participant not found").WithDetailCode(4)
	ErrParticipantNotPending = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Participant is not pending").WithDetailCode(5)
	ErrParticipantNotApproved = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Only an approved participant may join a team").WithDetailCode(6)
	ErrParticipantTeamInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Participant team assignment is invalid").WithDetailCode(7)
	ErrParticipantAccessForbidden = err.ErrForbidden.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Approved event participation is required").WithDetailCode(8)
	ErrParticipantFormRequired = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Complete the required participant form before joining").WithDetailCode(9)
	ErrInvitationRequired = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("A pending invitation is required").WithDetailCode(10)
	ErrInvitationEmailInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Invitation email is invalid").WithDetailCode(11)
	ErrTeamInvitationUnavailable = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("The invited team is no longer available").WithDetailCode(12)
	ErrInvitationExpired = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("The invitation has expired: the registration window is closed").WithDetailCode(13)
	ErrPseudonymsDisabled = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Pseudonyms are disabled for this event").WithDetailCode(14)
	ErrPseudonymInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Pseudonym must be 2 to 32 characters without control characters").WithDetailCode(15)
	ErrPseudonymTaken = err.ErrObjectExists.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("This pseudonym is already taken in this event").WithDetailCode(16)
	ErrPseudonymLocked = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Pseudonym can be changed only before the event starts").WithDetailCode(17)
	// ErrEventTasksClosed: a page or a form to confirm closes the tasks; the API gives nothing of them until then.
	ErrEventTasksClosed = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("The tasks are closed until the required confirmation").WithDetailCode(40)
	ErrEventFormRequired = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("A required event form must be completed before continuing").WithDetailCode(18)
	ErrParticipantKindInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Participant list kind must be participants, applications or invitations").WithDetailCode(19)
	ErrParticipantFieldNotEditable = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("This answer cannot be changed").WithDetailCode(20)
	ErrParticipantFieldsLocked = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Answers cannot be changed after the event finish").WithDetailCode(21)
	ErrParticipantAnswersInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Participant answers are invalid").WithDetailCode(22)
	ErrParticipantFieldPrefilled = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("This answer was filled in by the organizers and cannot be changed").WithDetailCode(23)
	ErrParticipantStaffFieldsInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
						WithMessage("Staff-only fields are invalid").WithDetailCode(24)
	// ErrParticipantAnswersChanged: the answer is no longer the one the organizer was editing (detail DetailField).
	ErrParticipantAnswersChanged = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("This answer was changed in the meantime: look at the new one").WithDetailCode(38)
	ErrStaffCannotParticipate = err.ErrForbidden.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Event owners and organizers cannot register as participants").WithDetailCode(25)
	ErrRegistrationNotOpen = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Registration is not open: the event is not published yet, or it has finished or been withdrawn").WithDetailCode(26)
	ErrParticipantFieldRequired = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("A required form field is not filled in").WithDetailCode(27)
	ErrParticipantFormInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("The form is invalid").WithDetailCode(28)
	// A form that does not exist or was never delivered to the caller: the two cases are one answer on purpose.
	ErrEventFormNotFound = err.ErrObjectNotFound.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("Event form not found").WithDetailCode(29)
	ErrEventFormNotFoundForAnswer = err.ErrObjectNotFound.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("Event form to answer not found").WithDetailCode(30)
	// ErrEventFormAnswerLocked: the answer waits for a check or is settled; the person does not change it now.
	ErrEventFormAnswerLocked = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("The answer of this form waits for a check or is settled").WithDetailCode(31)
	// ErrEventFormReviewTransition: the organizer's action does not fit the state of the answer.
	ErrEventFormReviewTransition = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("This action does not fit the state of the answer").WithDetailCode(32)
	// ErrEventFormImpactChanged: the number of people a requirement would stop is not the one the organizer saw; the
	// public context gives the numbers now.
	ErrEventFormImpactChanged = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("The number of people this would stop has changed").WithDetailCode(34)
	// ErrEventFormReasonInvalid: returning an answer and waiving a form need a reason of up to 1000 characters.
	ErrEventFormReasonInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
					WithMessage("A reason of up to 1000 characters is required").WithDetailCode(33)
	// ErrEventFormRuleInvalid: a delivery rule of a form is refused. The public context names the field of the rule
	// (DetailField) and what is wrong with it (ContextRuleReason, a closed list the frontend writes the text for).
	ErrEventFormRuleInvalid = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
				WithMessage("The delivery rule of the form is not valid").WithDetailCode(35)
)

// ErrEventFormHasAnswers: a form somebody has answered is kept; it can only be switched off.
var ErrEventFormHasAnswers = err.ErrConflict.WithObjectCode(model.ParticipantObjectCode).
	WithMessage("The form has answers and can only be switched off").WithDetailCode(39)

// ErrParticipantAnswerCheck: an answer does not pass the check of its question (DetailField names it).
var ErrParticipantAnswerCheck = err.ErrInvalidData.WithObjectCode(model.ParticipantObjectCode).
	WithMessage("An answer does not pass the check of its question").WithDetailCode(37)

// ContextRuleReason is the public context of ErrEventFormRuleInvalid that says what is wrong with the field.
const ContextRuleReason = "reason"

// Public error contexts of ErrEventFormImpactChanged.
const (
	ContextImpactPeople = "people"
	ContextImpactTeams  = "teams"
)

// DetailField names the form field key an answer error is about.
const DetailField = "field"
