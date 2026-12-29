package eventTeamModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// EventTeamObjectCode — next free detail code: 29
var (
	ErrEventTeamIdentityInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Event team event and captain identifiers are required").WithDetailCode(1)
	ErrEventTeamNameInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("Event team name is invalid").WithDetailCode(2)
	ErrEventTeamJoinCodeInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Event team join code is invalid").WithDetailCode(3)
	ErrEventTeamCaptainRequired = err.ErrForbidden.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Only the team captain may perform this action").WithDetailCode(4)
	ErrEventTeamCaptainInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("New team captain is invalid").WithDetailCode(5)
	ErrEventTeamFull = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("Event team is full").WithDetailCode(6)
	ErrEventTeamNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("Event team not found").WithDetailCode(7)
	ErrEventTeamParticipationInvalid = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
						WithMessage("Event is not configured for team participation").WithDetailCode(8)
	ErrEventTeamExists = err.ErrObjectExists.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("Event team already exists").WithDetailCode(9)
	ErrEventTeamRosterLocked = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Team roster is frozen after the event start; only an organizer can change it").WithDetailCode(10)
	ErrEventTeamCaptainMustTransfer = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Team captain must transfer captaincy before leaving").WithDetailCode(11)
	ErrEventTeamFieldsInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Team fields are invalid").WithDetailCode(12)
	ErrEventTeamNotAdmitted = err.ErrForbidden.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team is not admitted: it has fewer members than the event minimum").WithDetailCode(13)
	ErrEventTeamFieldNotEditable = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("This team field cannot be changed after the team is created").WithDetailCode(14)
	ErrEventTeamFieldsLocked = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Team fields cannot be changed after the event finishes").WithDetailCode(15)
	ErrEventTeamJoinCodeExpired = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The team join link has expired").WithDetailCode(16)
	ErrEventTeamJoinCodeExpiryInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
						WithMessage("The join link expiry is invalid").WithDetailCode(17)
	ErrEventTeamStaffFieldsInvalid = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("Staff-only fields are invalid").WithDetailCode(18)
	// ErrEventTeamAnswerCheck: an answer does not pass the check of its question (participant DetailField names it).
	ErrEventTeamAnswerCheck = err.ErrInvalidData.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("An answer does not pass the check of its question").WithDetailCode(28)
	ErrEventTeamModeratorsLocked = err.ErrForbidden.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The organizers team is always hidden and cannot be changed").WithDetailCode(19)
	ErrEventTeamSwitchLocked = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The team roster is locked: its members cannot move to another team").WithDetailCode(20)
	ErrEventTeamFormed = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team roster is locked").WithDetailCode(21)
	ErrEventTeamBelowMinimum = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The team has fewer members than the event minimum and cannot lock its roster").WithDetailCode(22)
	// ErrEventTeamAboveMaximum: a team larger than the maximum cannot confirm its roster.
	ErrEventTeamAboveMaximum = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The team has more members than the event maximum and cannot lock its roster").WithDetailCode(27)
	// ErrEventTeamRosterChanged: the numbers the organizer was asked about are no longer true.
	ErrEventTeamRosterChanged = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
					WithMessage("The teams changed since the question: look again").WithDetailCode(29)
	ErrEventTeamNotFormed = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team roster is not locked yet: tasks and laboratories open after the captain locks it").WithDetailCode(23)
	ErrEventTeamLeaveLocked = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team roster is locked: a member cannot leave on their own, ask the captain or the organizers").WithDetailCode(24)
	// ErrEventTeamStanding: the jury suspended or excluded the team: it cannot answer or open hints now.
	// ErrEventTeamExcluded: an excluded team stays hidden until the jury revises the decision.
	ErrEventTeamExcluded = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team is excluded by the jury: it stays out of the results until the decision is revised").WithDetailCode(26)
	ErrEventTeamStanding = err.ErrConflict.WithObjectCode(model.EventTeamObjectCode).
				WithMessage("The team cannot answer or open hints now").WithDetailCode(25)
)
