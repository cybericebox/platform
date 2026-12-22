// Package eventJournalModel is the log of the organiser's actions of an event: who, when, what, on which object, the
// short before and after, and the reason where one was given. A row is written in the transaction of the change it
// records (useCase/event/journal.go) and is never rewritten.
package eventJournalModel

import (
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
)

// Actions are "object.verb" names; the part before the first dot is the group a filter may name ("team" finds every
// "team.*"). The list is the contract with the readers of the log: add to it, never rename.
const (
	ActionLifecycleUpdated         = "lifecycle.updated"
	ActionConfigUpdated            = "settings.updated"
	ActionThemeUpdated             = "settings.theme_updated"
	ActionAppearanceUpdated        = "settings.appearance_updated"
	ActionBrandingUpdated          = "settings.branding_updated"
	ActionEventUpdated             = "event.updated"
	ActionEventRenamed             = "event.renamed"
	ActionEventArchived            = "event.archived"
	ActionEventRestored            = "event.restored"
	ActionPlacementUpdated         = "tasks.placement_updated"
	ActionInfrastructureAllowed    = "event.infrastructure_updated"
	ActionScoringUpdated           = "event.scoring_updated"
	ActionStageCreated             = "stage.created"
	ActionStageUpdated             = "stage.updated"
	ActionStageDeleted             = "stage.deleted"
	ActionStandsTimingUpdated      = "stands.timing_updated"
	ActionStandRecreated           = "stands.team_recreated"
	ActionStandDeviceReset         = "stands.device_reset"
	ActionStandDeviceRescue        = "stands.device_rescue"
	ActionPublishedLanding         = "pages.landing_published"
	ActionPublishedPage            = "pages.page_published"
	ActionPageGateUpdated          = "pages.gate_updated"
	ActionPageConfirmWaived        = "pages.confirmation_waived"
	ActionPublishedLiveLayout      = "pages.live_published"
	ActionFormAssigned             = "forms.assigned"
	ActionFormCreated              = "forms.created"
	ActionFormUpdated              = "forms.updated"
	ActionResultsSettings          = "results.settings_updated"
	ActionResultsOpened            = "results.opened"
	ActionExerciseVisibility       = "tasks.visibility_updated"
	ActionChallengeHintCosts       = "hints.costs_updated"
	ActionChallengeUpdated         = "tasks.challenge_updated"
	ActionParticipantApproved      = "participant.approved"
	ActionParticipantRejected      = "participant.rejected"
	ActionParticipantHidden        = "participant.visibility_updated"
	ActionParticipantMoved         = "participant.moved"
	ActionParticipantAssigned      = "participant.assigned"
	ActionParticipantReplaced      = "participant.replaced"
	ActionParticipantRemoved       = "participant.removed_from_team"
	ActionInvitationSent           = "participant.invited"
	ActionInvitationRevoked        = "participant.invitation_revoked"
	ActionInvitationAccepted       = "participant.invitation_accepted_for"
	ActionInvitationEmail          = "participant.invitation_email_changed"
	ActionTeamCreated              = "team.created"
	ActionTeamUpdated              = "team.updated"
	ActionTeamDeleted              = "team.deleted"
	ActionTeamCaptain              = "team.captain_changed"
	ActionTeamFormed               = "team.formed"
	ActionTeamAdmission            = "team.admission_changed"
	ActionTeamHidden               = "team.hidden_changed"
	ActionAttemptDecided           = "attempts.decided"
	ActionSolveAnnulled            = "attempts.solve_annulled"
	ActionRunStarted               = "run.started"
	ActionRunCancelled             = "run.cancelled"
	ActionRunExtended              = "run.extended"
	ActionStageTeamsChanged        = "stage.teams_changed"
	ActionStaffSet                 = "staff.set"
	ActionStaffRemoved             = "staff.removed"
	ActionLifecycleUpdated         = "lifecycle.updated"
	ActionConfigUpdated            = "settings.updated"
	ActionThemeUpdated             = "settings.theme_updated"
	ActionAppearanceUpdated        = "settings.appearance_updated"
	ActionBrandingUpdated          = "settings.branding_updated"
	ActionEventUpdated             = "event.updated"
	ActionEventRenamed             = "event.renamed"
	ActionEventArchived            = "event.archived"
	ActionEventRestored            = "event.restored"
	ActionPlacementUpdated         = "tasks.placement_updated"
	ActionInfrastructureAllowed    = "event.infrastructure_updated"
	ActionScoringUpdated           = "event.scoring_updated"
	ActionStageCreated             = "stage.created"
	ActionStageUpdated             = "stage.updated"
	ActionStageDeleted             = "stage.deleted"
	ActionStandsTimingUpdated      = "stands.timing_updated"
	ActionStandRecreated           = "stands.team_recreated"
	ActionStandDeviceReset         = "stands.device_reset"
	ActionStandDeviceRescue        = "stands.device_rescue"
	ActionPublishedLanding         = "pages.landing_published"
	ActionPublishedPage            = "pages.page_published"
	ActionPageGateUpdated          = "pages.gate_updated"
	ActionPageConfirmWaived        = "pages.confirmation_waived"
	ActionPublishedLiveLayout      = "pages.live_published"
	ActionFormAssigned             = "forms.assigned"
	ActionFormCreated              = "forms.created"
	ActionFormUpdated              = "forms.updated"
	ActionResultsSettings          = "results.settings_updated"
	ActionResultsOpened            = "results.opened"
	ActionExerciseVisibility       = "tasks.visibility_updated"
	ActionChallengeHintCosts       = "hints.costs_updated"
	ActionChallengeUpdated         = "tasks.challenge_updated"
	ActionParticipantApproved      = "participant.approved"
	ActionParticipantRejected      = "participant.rejected"
	ActionParticipantHidden        = "participant.visibility_updated"
	ActionParticipantMoved         = "participant.moved"
	ActionParticipantAssigned      = "participant.assigned"
	ActionParticipantReplaced      = "participant.replaced"
	ActionParticipantRemoved       = "participant.removed_from_team"
	ActionInvitationSent           = "participant.invited"
	ActionInvitationRevoked        = "participant.invitation_revoked"
	ActionInvitationAccepted       = "participant.invitation_accepted_for"
	ActionInvitationEmail          = "participant.invitation_email_changed"
	ActionTeamCreated              = "team.created"
	ActionTeamUpdated              = "team.updated"
	ActionTeamDeleted              = "team.deleted"
	ActionTeamCaptain              = "team.captain_changed"
	ActionTeamFormed               = "team.formed"
	ActionTeamAdmission            = "team.admission_changed"
	ActionTeamHidden               = "team.hidden_changed"
	ActionAttemptDecided           = "attempts.decided"
	ActionSolveAnnulled            = "attempts.solve_annulled"
	ActionQuestionAnswerAdded      = "question.answer_added"
	ActionQuestionWithdrawn        = "question.withdrawn"
	ActionQuestionCorrectionUndone = "question.correction_undone"
	ActionStaffSet                 = "staff.set"
	ActionStaffRemoved             = "staff.removed"
)

// Object types of an entry.
const (
	ObjectEvent       = "event"
	ObjectStage       = "stage"
	ObjectTeam        = "team"
	ObjectParticipant = "participant"
	ObjectTask        = "task"
	ObjectChallenge   = "challenge"
	ObjectAttempt     = "attempt"
	ObjectPage        = "page"
	ObjectForm        = "form"
	ObjectStand       = "stand"
	ObjectStaff       = "staff"
)

// Limits of one entry.
const (
	MaxReasonLength = 1000
	MaxFactLength   = 200
	maxFacts        = 24
)

// Facts are the short before or after of an entry: a few named values (a flag, a time, a count, a state name). A fact
// never holds a person's name, address or answer; people and teams are named by id only.
type Facts map[string]any

// Entry is one row of the log. ActorID is uuid.Nil for a change the platform made on its own.
type Entry struct {
	ID          uuid.UUID
	EventID     uuid.UUID
	At          time.Time
	ActorID     uuid.UUID
	Action      string
	ObjectType  string
	ObjectID    uuid.UUID
	ObjectLabel string
	Before      Facts
	After       Facts
	Reason      string
}

var (
	actionPattern = regexp.MustCompile(`^[a-z][a-z_]*(\.[a-z][a-z_]*)+$`)
	keyPattern    = regexp.MustCompile(`^[a-z][a-z0-9_]{0,40}$`)
	// personalKeys are names a fact must never carry: a log entry records what changed, not who the people are.
	personalKeys = []string{"email", "name", "first_name", "last_name", "phone", "address", "ip", "answer", "flag", "password", "token", "note"}
)

// Validate refuses an entry that could carry personal data or that the table would refuse.
func (e Entry) Validate() error {
	if e.EventID == uuid.Nil {
		return fmt.Errorf("event journal: no event")
	}
	if !actionPattern.MatchString(e.Action) || len(e.Action) > 64 {
		return fmt.Errorf("event journal: bad action %q", e.Action)
	}
	if len(e.ObjectType) < 2 || len(e.ObjectType) > 32 {
		return fmt.Errorf("event journal: bad object type %q", e.ObjectType)
	}
	if utf8.RuneCountInString(e.ObjectLabel) > 200 {
		return fmt.Errorf("event journal: label too long")
	}
	if utf8.RuneCountInString(e.Reason) > MaxReasonLength {
		return fmt.Errorf("event journal: reason too long")
	}
	for _, facts := range []Facts{e.Before, e.After} {
		if err := facts.validate(); err != nil {
			return err
		}
	}
	return nil
}

func (f Facts) validate() error {
	if len(f) > maxFacts {
		return fmt.Errorf("event journal: too many facts")
	}
	for key, value := range f {
		if !keyPattern.MatchString(key) {
			return fmt.Errorf("event journal: bad fact name %q", key)
		}
		for _, personal := range personalKeys {
			if key == personal || strings.HasSuffix(key, "_"+personal) {
				return fmt.Errorf("event journal: fact %q may hold personal data", key)
			}
		}
		switch v := value.(type) {
		case nil, bool, int, int32, int64, float64:
		case time.Time:
		case string:
			if utf8.RuneCountInString(v) > MaxFactLength || strings.Contains(v, "@") {
				return fmt.Errorf("event journal: fact %q is not a short fact", key)
			}
		case uuid.UUID:
		case []string:
			if len(v) > 50 {
				return fmt.Errorf("event journal: fact %q has too many values", key)
			}
			for _, s := range v {
				if utf8.RuneCountInString(s) > MaxFactLength || strings.Contains(s, "@") {
					return fmt.Errorf("event journal: fact %q is not a short fact", key)
				}
			}
		default:
			return fmt.Errorf("event journal: fact %q has an unsupported type %T", key, value)
		}
	}
	return nil
}
