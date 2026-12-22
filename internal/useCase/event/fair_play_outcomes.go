package event

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	eventTeamModel "github.com/cybericebox/backend/internal/model/eventTeam"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
)

// What a decision of the jury does, and how a revision undoes it. Everything here runs in the unit of work of the decision, so the
// decision and its effect are one thing or none.

func mergeIDs(a, b []uuid.UUID) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	out := make([]uuid.UUID, 0, len(a)+len(b))
	for _, id := range append(append([]uuid.UUID{}, a...), b...) {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// applyOutcome applies the outcome and fills what the decision row keeps: the target, what a revision needs to undo it and the
// teams the message goes to.
func (u *EventUseCase) applyOutcome(ctx context.Context, repo IRepository, eventID uuid.UUID, current FairPlayCaseDetailView, in DecideFairPlayCaseInput, reason string, by uuid.UUID, now time.Time, d *postgres.CreateFairPlayDecisionParams) error {
	subjects := make([]uuid.UUID, 0, len(current.Teams))
	for _, t := range current.Teams {
		if t.Role == string(fairPlayCaseModel.RoleSubject) {
			subjects = append(subjects, t.ID)
		}
	}
	switch in.Outcome {
	case fairPlayCaseModel.OutcomeNothing:
		return nil
	case fairPlayCaseModel.OutcomeWarning:
		d.NotifyTeamIds = subjects
		return nil
	case fairPlayCaseModel.OutcomeAnswerAnnulled:
		view, err := u.annulSolveIn(ctx, repo, eventID, in.TeamID, in.ChallengeID, reason, by, now)
		if err != nil {
			return err
		}
		d.AnnulTeamID = uuid.NullUUID{UUID: in.TeamID, Valid: true}
		d.AnnulChallengeID = uuid.NullUUID{UUID: in.ChallengeID, Valid: true}
		d.AnnulledAttempts = view.AttemptIDs
		d.NotifyTeamIds = []uuid.UUID{in.TeamID}
		return nil
	case fairPlayCaseModel.OutcomeTeamSuspended, fairPlayCaseModel.OutcomeTeamExcluded:
		d.TargetTeamID = uuid.NullUUID{UUID: in.TeamID, Valid: true}
		d.NotifyTeamIds = []uuid.UUID{in.TeamID}
		return u.setStanding(ctx, repo, eventID, in.TeamID, in.Outcome, true, reason, by, now)
	case fairPlayCaseModel.OutcomePersonExcluded:
		d.TargetTeamID = uuid.NullUUID{UUID: in.TeamID, Valid: true}
		d.TargetUserID = uuid.NullUUID{UUID: in.UserID, Valid: true}
		d.NotifyTeamIds = []uuid.UUID{in.TeamID}
		restore, err := u.excludePerson(ctx, repo, eventID, in.TeamID, in.UserID, reason, by, now)
		if err != nil {
			return err
		}
		raw, err := json.Marshal(restore)
		d.Restore = raw
		return err
	}
	return fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err()
}

// undoOutcome takes back what the earlier decision did: the annulled answer comes back, a standing is lifted, a person returns to their
// team as a member. It returns how many answers came back.
func (u *EventUseCase) undoOutcome(ctx context.Context, repo IRepository, eventID, caseID uuid.UUID, last postgres.GetFairPlayDecisionTargetsRow, reason string, by uuid.UUID, now time.Time) (int, error) {
	// A standing (or an excluded person) stays while another case still stands on the same outcome against the same team (person).
	if outcome := fairPlayCaseModel.Outcome(last.Outcome); last.TargetTeamID.Valid &&
		(outcome == fairPlayCaseModel.OutcomeTeamSuspended || outcome == fairPlayCaseModel.OutcomeTeamExcluded || outcome == fairPlayCaseModel.OutcomePersonExcluded) {
		others, err := repo.CountFairPlayDecisionsInForce(ctx, postgres.CountFairPlayDecisionsInForceParams{InEvent: eventID, ExceptCase: caseID, InOutcome: last.Outcome,
			InTeam: last.TargetTeamID.UUID, InUser: last.TargetUserID})
		if err != nil {
			return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to count the decisions still in force").Err()
		}
		if others > 0 {
			return 0, nil
		}
	}
	switch fairPlayCaseModel.Outcome(last.Outcome) {
	case fairPlayCaseModel.OutcomeAnswerAnnulled:
		if len(last.AnnulledAttempts) == 0 || !last.AnnulTeamID.Valid || !last.AnnulChallengeID.Valid {
			return 0, nil
		}
		if err := u.restoreSolveIn(ctx, repo, eventID, last.AnnulTeamID.UUID, last.AnnulChallengeID.UUID, last.AnnulledAttempts, reason, by, now); err != nil {
			return 0, err
		}
		return len(last.AnnulledAttempts), nil
	case fairPlayCaseModel.OutcomeTeamSuspended, fairPlayCaseModel.OutcomeTeamExcluded:
		if last.TargetTeamID.Valid {
			return 0, u.setStanding(ctx, repo, eventID, last.TargetTeamID.UUID, fairPlayCaseModel.Outcome(last.Outcome), false, reason, by, now)
		}
	case fairPlayCaseModel.OutcomePersonExcluded:
		if last.TargetTeamID.Valid && last.TargetUserID.Valid {
			return 0, u.reinstatePerson(ctx, repo, eventID, last.TargetTeamID.UUID, last.TargetUserID.UUID, reason, by, now)
		}
	}
	return 0, nil
}

// setStanding suspends or excludes a team (on) or lifts it (off). An excluded team is hidden for as long as it is excluded; lifting the
// exclusion gives the flag back as it was.
func (u *EventUseCase) setStanding(ctx context.Context, repo IRepository, eventID, teamID uuid.UUID, outcome fairPlayCaseModel.Outcome, on bool, reason string, by uuid.UUID, now time.Time) error {
	teams := eventTeamRepo.New(repo)
	team, err := teams.GetByID(ctx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if team.Moderators {
		return fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	suspended, excluded, hidden, hiddenBefore := team.SuspendedAt, team.ExcludedAt, team.Hidden, team.HiddenBeforeExclusion
	var action string
	switch {
	case outcome == fairPlayCaseModel.OutcomeTeamSuspended && on:
		suspended, action = &now, eventJournalModel.ActionTeamSuspended
	case outcome == fairPlayCaseModel.OutcomeTeamSuspended:
		suspended, action = nil, eventJournalModel.ActionTeamRestored
	case on:
		if excluded == nil {
			before := team.Hidden
			hiddenBefore = &before
		}
		excluded, hidden, action = &now, true, eventJournalModel.ActionTeamExcluded
	default:
		excluded, action = nil, eventJournalModel.ActionTeamRestored
		hidden = false
		if hiddenBefore != nil {
			hidden = *hiddenBefore
		}
		hiddenBefore = nil
	}
	if ok, setErr := teams.SetStanding(ctx, eventID, teamID, suspended, excluded, hidden, hiddenBefore, now); setErr != nil {
		return model.ErrPlatform.WithError(setErr).WithMessage("Failed to set the standing of the team").Err()
	} else if !ok {
		return fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	if hidden != team.Hidden {
		if err = recordScoreboardRecalculation(ctx, repo, eventID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: action, ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID, Reason: reason,
		Before: eventJournalModel.Facts{"suspended": team.SuspendedAt != nil, "excluded": team.ExcludedAt != nil},
		After:  eventJournalModel.Facts{"suspended": suspended != nil, "excluded": excluded != nil}})
}

// personRestore is what a revision needs to bring an excluded person back.
type personRestore struct {
	TeamID     uuid.UUID `json:"team_id"`
	WasCaptain bool      `json:"was_captain"`
	NewCaptain uuid.UUID `json:"new_captain,omitempty"`
}

// excludePerson takes a person out of their team and closes their access to the event; the team stays. A captain hands the captaincy to
// another member first; a person who is alone in the team cannot be excluded (exclude the team).
func (u *EventUseCase) excludePerson(ctx context.Context, repo IRepository, eventID, teamID, userID uuid.UUID, reason string, by uuid.UUID, now time.Time) (personRestore, error) {
	out := personRestore{TeamID: teamID}
	if userID == uuid.Nil {
		return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	if err := lockTeamRoster(ctx, repo, eventID); err != nil {
		return out, err
	}
	teams, participants := eventTeamRepo.New(repo), participantRepo.New(repo)
	team, err := teams.GetByID(ctx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return out, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	participant, err := participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return out, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.TeamID == nil || *participant.TeamID != teamID || participant.Status != participantModel.StatusApproved {
		return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	// In an individual event the team is the person: excluding the person would leave an empty team and nobody to appeal.
	if team.Individual {
		return out, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err()
	}
	if team.IsCaptain(userID) {
		members, listErr := participants.TeamMembers(ctx, eventID, []uuid.UUID{teamID})
		if listErr != nil {
			return out, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list team members").Err()
		}
		var successor uuid.UUID
		for _, m := range members {
			if m.UserID != userID {
				successor = m.UserID
				break
			}
		}
		if successor == uuid.Nil {
			return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		expected := team.UpdatedAt
		if err = team.TransferCaptain(successor, userID, now); err != nil {
			return out, err
		}
		if affected, updateErr := teams.Update(ctx, team, expected); updateErr != nil {
			return out, model.ErrPlatform.WithError(updateErr).WithMessage("Failed to transfer team captaincy").Err()
		} else if affected == 0 {
			return out, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		if _, roleErr := participants.SetTeamRole(ctx, eventID, userID, teamID, participantModel.TeamRoleMember); roleErr != nil {
			return out, model.ErrPlatform.WithError(roleErr).WithMessage("Failed to demote the team captain").Err()
		}
		if _, roleErr := participants.SetTeamRole(ctx, eventID, successor, teamID, participantModel.TeamRoleCaptain); roleErr != nil {
			return out, model.ErrPlatform.WithError(roleErr).WithMessage("Failed to promote the new team captain").Err()
		}
		out.WasCaptain, out.NewCaptain = true, successor
	}
	if affected, removeErr := teams.TryRemoveMember(ctx, eventID, teamID, now); removeErr != nil {
		return out, model.ErrPlatform.WithError(removeErr).WithMessage("Failed to remove team member").Err()
	} else if affected == 0 {
		return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	if affected, clearErr := participants.ClearTeam(ctx, eventID, userID, teamID); clearErr != nil {
		return out, model.ErrPlatform.WithError(clearErr).WithMessage("Failed to clear participant team").Err()
	} else if affected == 0 {
		return out, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
	}
	if err = removeFromEvent(ctx, participants, participant, now); err != nil {
		return out, err
	}
	if err = u.requestLabAccessSyncInTransaction(ctx, repo, teamID, now); err != nil {
		return out, err
	}
	return out, u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionParticipantExcluded,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID, Reason: reason,
		Before: eventJournalModel.Facts{"team_id": teamID.String(), "captain": out.WasCaptain}, After: eventJournalModel.Facts{"left_event": true}})
}

// reinstatePerson brings an excluded person back as a member of their team (the captaincy stays with whoever took it). The team must
// still have a seat.
func (u *EventUseCase) reinstatePerson(ctx context.Context, repo IRepository, eventID, teamID, userID uuid.UUID, reason string, by uuid.UUID, now time.Time) error {
	if err := lockTeamRoster(ctx, repo, eventID); err != nil {
		return err
	}
	teams, participants := eventTeamRepo.New(repo), participantRepo.New(repo)
	if _, err := teams.GetByID(ctx, eventID, teamID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	participant, err := participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.Status != participantModel.StatusApproved {
		participant.Reinstate(now, by)
		if affected, updateErr := participants.Reinstate(ctx, participant); updateErr != nil {
			return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to reinstate the participant").Err()
		} else if affected == 0 {
			return participantModel.ErrParticipantNotFound.Err()
		}
	}
	if participant.TeamID == nil {
		config, cfgErr := eventConfigRepo.New(repo).Get(ctx, eventID)
		if cfgErr != nil {
			return model.ErrPlatform.WithError(cfgErr).WithMessage("Failed to get event config").Err()
		}
		if err = participant.AssignTeam(teamID, participantModel.TeamRoleMember); err != nil {
			return err
		}
		if affected, addErr := teams.TryAddMember(ctx, eventID, teamID, config.MaxTeamSize, now); addErr != nil {
			return model.ErrPlatform.WithError(addErr).WithMessage("Failed to reserve team membership").Err()
		} else if affected == 0 {
			return eventTeamModel.ErrEventTeamFull.Err()
		}
		if affected, assignErr := participants.AssignTeam(ctx, participant); assignErr != nil {
			return model.ErrPlatform.WithError(assignErr).WithMessage("Failed to assign event team").Err()
		} else if affected == 0 {
			return participantModel.ErrParticipantTeamInvalid.Err()
		}
	}
	if err = u.requestLabAccessSyncInTransaction(ctx, repo, teamID, now); err != nil {
		return err
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionParticipantRestored,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID, Reason: reason,
		After: eventJournalModel.Facts{"team_id": teamID.String()}})
}

// refuseOwnTeam refuses a person who is, or ever was in this event, a member of one of the teams: such a person does not decide the case of
// their own team, revise it or answer its appeal (the owner included).
func refuseOwnTeam(ctx context.Context, repo IRepository, eventID, by uuid.UUID, teamIDs []uuid.UUID) error {
	if by == uuid.Nil || len(teamIDs) == 0 {
		return nil
	}
	texts := make([]string, 0, len(teamIDs))
	for _, id := range teamIDs {
		texts = append(texts, id.String())
	}
	member, err := repo.WasMemberOfTeams(ctx, postgres.WasMemberOfTeamsParams{EventID: eventID, UserID: by, TeamIds: teamIDs, TeamTexts: texts})
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check the membership of the person").Err()
	}
	if member {
		return fairPlayCaseModel.ErrFairPlayOwnTeam.Err()
	}
	return nil
}
