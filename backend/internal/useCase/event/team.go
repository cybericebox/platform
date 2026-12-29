package event

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnswerFileRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labBindingRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// JoinTeam joins an approved, currently unassigned participant to a team by
// its regenerable code. Capacity reservation and membership assignment share
// one unit of work, so a failed assignment cannot leave a phantom member.
func (u *EventUseCase) JoinTeam(ctx context.Context, eventID, userID uuid.UUID, joinCode string) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}

	configs := eventConfigRepo.New(txRepo)
	teams := eventTeamRepo.New(txRepo)
	participants := participantRepo.New(txRepo)
	config, err := configs.Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	rosterEvent, err := openRosterEvent(txCtx, txRepo, eventID, time.Now())
	if err != nil {
		return err
	}
	team, err := teams.GetByJoinCode(txCtx, eventID, joinCode)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if err = team.CheckJoinCodeActive(time.Now()); err != nil {
		return err
	}
	if closed, closedErr := teamClosed(txCtx, txRepo, eventID, team, rosterEvent.Lifecycle, time.Now()); closedErr != nil {
		return closedErr
	} else if closed {
		return eventTeamModel.ErrEventTeamFormed.Err()
	}
	participant, err := participants.Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get participant").Err()
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, userID, eventFormModel.CapabilityTeamJoinOrCreate); err != nil {
		return err
	}
	if err = participant.AssignTeam(team.ID, participantModel.TeamRoleMember); err != nil {
		return err
	}
	now := time.Now()
	if affected, err := teams.TryAddMember(txCtx, eventID, team.ID, config.MaxTeamSize, now); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to reserve team membership").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamFull.Err()
	}
	if affected, err := participants.AssignTeam(txCtx, participant); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to join event team").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, team.ID, now); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to join event team").Err()
	}
	return nil
}

// AssignParticipantToTeam is the moderator counterpart to JoinTeam. Access is
// enforced by the management handler; this method preserves the same capacity
// and participant-state invariants without requiring a participant join code.
func (u *EventUseCase) AssignParticipantToTeam(ctx context.Context, eventID, teamID, userID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	teams, participants := eventTeamRepo.New(txRepo), participantRepo.New(txRepo)
	if _, err = teams.GetByID(txCtx, eventID, teamID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	participant, err := participants.Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.TeamID != nil {
		// Already in a team: the organizer's "assign" is a move (a no-op for the same team).
		fromTeamID := *participant.TeamID
		if moved, moveErr := u.moveMemberInTransaction(
			txCtx,
			txRepo,
			eventID,
			participant,
			fromTeamID,
			teamID,
			config.MaxTeamSize,
		); moveErr != nil {
			return moveErr
		} else if !moved {
			return nil
		}
		if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionParticipantMoved,
			ObjectType: eventJournalModel.ObjectParticipant, ObjectID: participant.UserID,
			Before: eventJournalModel.Facts{"team_id": fromTeamID}, After: eventJournalModel.Facts{"team_id": teamID}}); err != nil {
			return err
		}
		if err = unit.Save(); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to move team member").Err()
		}
		u.dropMemberLabClient(ctx, eventID, fromTeamID, participant.UserID)
		return nil
	}
	if err = participant.AssignTeam(teamID, participantModel.TeamRoleMember); err != nil {
		return err
	}
	if affected, err := teams.TryAddMember(txCtx, eventID, teamID, config.MaxTeamSize, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to reserve team membership").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamFull.Err()
	}
	if affected, err := participants.AssignTeam(txCtx, participant); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to assign event team").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, time.Now()); err != nil {
		return err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionParticipantAssigned,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID,
		After: eventJournalModel.Facts{"team_id": teamID}}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to assign event team").Err()
	}
	return nil
}

// MoveParticipantToTeam moves a member of one team to another as an organizer. Organizers are never time-limited:
// a formed team or a started event does not stop the move (members themselves cannot switch teams then). The
// captain cannot be moved before the captaincy is transferred; the target must have a seat. Both teams get their
// lab access recomputed.
func (u *EventUseCase) MoveParticipantToTeam(
	ctx context.Context,
	eventID, userID, toTeamID uuid.UUID,
) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer restoreUnit(unit)
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	participant, err := participantRepo.New(txRepo).Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.TeamID == nil {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	fromTeamID := *participant.TeamID
	moved, err := u.moveMemberInTransaction(
		txCtx,
		txRepo,
		eventID,
		participant,
		fromTeamID,
		toTeamID,
		config.MaxTeamSize,
	)
	if err != nil || !moved {
		return err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionParticipantMoved,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID,
		Before: eventJournalModel.Facts{"team_id": fromTeamID}, After: eventJournalModel.Facts{"team_id": toTeamID}}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to move team member").Err()
	}
	u.dropMemberLabClient(ctx, eventID, fromTeamID, userID)
	return nil
}

// teamOrNotFound reads a team of the event, a missing one is the coded not-found error.
func teamOrNotFound(
	ctx context.Context,
	teams *eventTeamRepo.Repository,
	eventID, teamID uuid.UUID,
) (eventTeamModel.EventTeam, error) {
	team, err := teams.GetByID(ctx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.EventTeam{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return eventTeamModel.EventTeam{}, model.ErrPlatform.WithError(err).
			WithMessage("Failed to get event team").
			Err()
	}
	return team, nil
}

// moveMemberInTransaction does the move under the caller's roster lock; false: nothing to do (already there).
func (u *EventUseCase) moveMemberInTransaction(
	ctx context.Context,
	repo IRepository,
	eventID uuid.UUID,
	participant participantModel.Participant,
	fromTeamID, toTeamID uuid.UUID,
	maxTeamSize int32,
) (bool, error) {
	if fromTeamID == toTeamID {
		return false, nil
	}
	teams, participants := eventTeamRepo.New(repo), participantRepo.New(repo)
	from, err := teamOrNotFound(ctx, teams, eventID, fromTeamID)
	if err != nil {
		return false, err
	}
	to, err := teamOrNotFound(ctx, teams, eventID, toTeamID)
	if err != nil {
		return false, err
	}
	if from.Moderators || to.Moderators {
		return false, eventTeamModel.ErrEventTeamModeratorsLocked.Err()
	}
	if from.Individual || to.Individual {
		return false, eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	if participant.Status != participantModel.StatusApproved {
		return false, participantModel.ErrParticipantNotApproved.Err()
	}
	if from.IsCaptain(participant.UserID) ||
		(participant.TeamRole != nil && *participant.TeamRole == participantModel.TeamRoleCaptain) {
		return false, eventTeamModel.ErrEventTeamCaptainMustTransfer.Err()
	}
	now := time.Now()
	if affected, addErr := teams.TryAddMember(
		ctx,
		eventID,
		toTeamID,
		maxTeamSize,
		now,
	); addErr != nil {
		return false, model.ErrPlatform.WithError(addErr).
			WithMessage("Failed to reserve team membership").
			Err()
	} else if affected == 0 {
		return false, eventTeamModel.ErrEventTeamFull.Err()
	}
	if affected, removeErr := teams.TryRemoveMember(
		ctx,
		eventID,
		fromTeamID,
		now,
	); removeErr != nil {
		return false, model.ErrPlatform.WithError(removeErr).
			WithMessage("Failed to remove team member").
			Err()
	} else if affected == 0 {
		return false, participantModel.ErrParticipantTeamInvalid.Err()
	}
	if affected, moveErr := participants.MoveTeam(
		ctx,
		eventID,
		participant.UserID,
		fromTeamID,
		toTeamID,
	); moveErr != nil {
		return false, model.ErrPlatform.WithError(moveErr).
			WithMessage("Failed to move team member").
			Err()
	} else if affected == 0 {
		return false, participantModel.ErrParticipantTeamInvalid.Err()
	}
	for _, teamID := range []uuid.UUID{fromTeamID, toTeamID} {
		if err = u.requestLabAccessSyncInTransaction(ctx, repo, teamID, now); err != nil {
			return false, err
		}
	}
	return true, nil
}

// CreateManagedTeam creates a team on behalf of an event manager. It retains
// the participation, capacity and approved-captain rules, but intentionally
// does not apply self-service roster/form gates: management is needed to fix
// registrations and rosters after those windows close.
func (u *EventUseCase) CreateManagedTeam(ctx context.Context, eventID uuid.UUID, in CreateManagedTeamInput) (TeamView, error) {
	if u.uow == nil {
		return TeamView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return TeamView{}, err
	}
	defer unit.Restore()
	if _, err = txRepo.LockEventForTeamChange(txCtx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamView{}, eventModel.ErrEventNotFound.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock event for team creation").Err()
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return TeamView{}, eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	if config.MaxTeams != nil {
		count, countErr := txRepo.CountEventTeams(txCtx, eventID)
		if countErr != nil {
			return TeamView{}, model.ErrPlatform.WithError(countErr).WithMessage("Failed to count event teams").Err()
		}
		if count >= int64(*config.MaxTeams) {
			return TeamView{}, eventTeamModel.ErrEventTeamFull.Err()
		}
	}
	participants := participantRepo.New(txRepo)
	captain, err := participants.Get(txCtx, eventID, in.CaptainID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamView{}, participantModel.ErrParticipantNotFound.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team captain").Err()
	}
	if captain.Status != participantModel.StatusApproved {
		return TeamView{}, participantModel.ErrParticipantNotApproved.Err()
	}
	if captain.TeamID != nil {
		return TeamView{}, participantModel.ErrParticipantTeamInvalid.Err()
	}
	fields, err := validateTeamFieldAnswers(txCtx, txRepo, eventID, uuid.Nil, uuid.Nil, in.Fields, false)
	if err != nil {
		return TeamView{}, err
	}
	now := time.Now()
	team, err := eventTeamModel.New(eventID, in.CaptainID, in.Name, uuid.Must(uuid.NewV4()).String(), now)
	if err != nil {
		return TeamView{}, err
	}
	teams := eventTeamRepo.New(txRepo)
	created, err := teams.Create(txCtx, team)
	if err != nil {
		if creator, ok := repositoryTools.UniqueViolationError(err, eventTeamModel.ErrEventTeamExists); ok {
			return TeamView{}, creator.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create event team").Err()
	}
	if len(fields.values) > 0 {
		if err = saveTeamFields(txCtx, txRepo, eventID, created.ID, fields); err != nil {
			return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save team fields").Err()
		}
		if err = fields.attach(txCtx, eventAnswerFileRepo.New(txRepo), eventID, eventFormModel.AnswerScopeTeam, created.ID); err != nil {
			return TeamView{}, err
		}
	}
	if err = captain.AssignTeam(created.ID, participantModel.TeamRoleCaptain); err != nil {
		return TeamView{}, err
	}
	if affected, assignErr := participants.AssignTeam(txCtx, captain); assignErr != nil {
		return TeamView{}, model.ErrPlatform.WithError(assignErr).WithMessage("Failed to assign team captain").Err()
	} else if affected == 0 {
		return TeamView{}, participantModel.ErrParticipantTeamInvalid.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, created.ID, now); err != nil {
		return TeamView{}, err
	}
	view, err := managedTeamView(txCtx, txRepo, eventID, created)
	if err != nil {
		return TeamView{}, err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamCreated,
		ObjectType: eventJournalModel.ObjectTeam, ObjectID: created.ID,
		After: eventJournalModel.Facts{"captain_id": in.CaptainID}}); err != nil {
		return TeamView{}, err
	}
	if err = unit.Save(); err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create event team").Err()
	}
	return view, nil
}

// UpdateManagedTeam changes a team's display state after event-level access
// is verified by the handler. It uses the aggregate's moderator mutation,
// retaining name validation and optimistic-lock protection.
func (u *EventUseCase) UpdateManagedTeam(ctx context.Context, eventID, teamID uuid.UUID, in UpdateManagedTeamInput) (TeamView, error) {
	if u.uow == nil {
		return TeamView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return TeamView{}, err
	}
	defer unit.Restore()
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	expected := team.UpdatedAt
	hiddenChanged := team.Hidden != in.Hidden
	wasHidden, previousName := team.Hidden, team.Name
	if err = team.UpdateByModerator(in.Name, in.Hidden, time.Now()); err != nil {
		return TeamView{}, err
	}
	if affected, updateErr := teams.Update(txCtx, team, expected); updateErr != nil {
		if creator, ok := repositoryTools.UniqueViolationError(updateErr, eventTeamModel.ErrEventTeamExists); ok {
			return TeamView{}, creator.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(updateErr).WithMessage("Failed to update event team").Err()
	} else if affected == 0 {
		return TeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
	}
	// Moderators may change any team field at any time; answers are still
	// validated against the configured team fields.
	if in.Fields != nil {
		if len(in.Unseen) > 0 {
			current, currentErr := teams.GetExtraFields(txCtx, eventID, teamID)
			if currentErr != nil {
				return TeamView{}, teamLookupError(currentErr)
			}
			for key := range in.Unseen {
				if value, ok := current[key]; ok {
					in.Fields[key] = value
				}
			}
		}
		fields, fieldErr := validateTeamFieldAnswers(txCtx, txRepo, eventID, uuid.Nil, teamID, in.Fields, false)
		if fieldErr != nil {
			return TeamView{}, fieldErr
		}
		// Staff-only values are edited through their own endpoint (audited):
		// this form never rewrites them.
		if fields.values, err = keepTeamStaffValues(txCtx, teams, eventID, teamID, fields.values); err != nil {
			return TeamView{}, err
		}
		if err = saveTeamFields(txCtx, txRepo, eventID, teamID, fields); err != nil {
			return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save team fields").Err()
		}
		if err = fields.attach(txCtx, eventAnswerFileRepo.New(txRepo), eventID, eventFormModel.AnswerScopeTeam, teamID); err != nil {
			return TeamView{}, err
		}
	}
	view, err := managedTeamView(txCtx, txRepo, eventID, team)
	if err != nil {
		return TeamView{}, err
	}
	if hiddenChanged {
		if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
			return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
	}
	// The log names what changed, never the team's name: a person may be the name of an individual team.
	if renamed := previousName != team.Name; hiddenChanged || renamed || in.Fields != nil {
		if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamUpdated,
			ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID,
			Before: eventJournalModel.Facts{"hidden": wasHidden}, After: eventJournalModel.Facts{"hidden": in.Hidden,
				"renamed": renamed, "fields_changed": in.Fields != nil}}); err != nil {
			return TeamView{}, err
		}
	}
	if err = unit.Save(); err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update event team").Err()
	}
	return view, nil
}

// SetTeamHidden hides a team from the results or shows it again. Visibility is
// applied when results are read, so nothing is recomputed here: the result
// revision advances and every reader (scoreboard, dynamic points, first blood,
// counters, solvers list, live) refreshes. The moderators team is always
// hidden and cannot be toggled.
func (u *EventUseCase) SetTeamHidden(ctx context.Context, eventID, teamID uuid.UUID, hidden bool, reason string) (TeamView, error) {
	reason, err := cleanReason(reason)
	if err != nil {
		return TeamView{}, err
	}
	if u.uow == nil {
		return TeamView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return TeamView{}, err
	}
	defer unit.Restore()
	if moderators, mErr := u.withTx(txRepo).stands.GetModeratorsTeam(txCtx, eventID); mErr == nil && moderators.ID == teamID {
		return TeamView{}, eventTeamModel.ErrEventTeamModeratorsLocked.Err()
	}
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if !hidden && team.ExcludedAt != nil {
		return TeamView{}, eventTeamModel.ErrEventTeamExcluded.Err()
	}
	wasHidden := team.Hidden
	changed, err := teams.SetHidden(txCtx, eventID, teamID, hidden, time.Now())
	if err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update team visibility").Err()
	}
	if changed {
		team.Hidden = hidden
		if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
			return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
		if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamHidden,
			ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID, Reason: reason,
			Before: eventJournalModel.Facts{"hidden": wasHidden}, After: eventJournalModel.Facts{"hidden": hidden}}); err != nil {
			return TeamView{}, err
		}
	}
	view, err := managedTeamView(txCtx, txRepo, eventID, team)
	if err != nil {
		return TeamView{}, err
	}
	if err = unit.Save(); err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update team visibility").Err()
	}
	return view, nil
}

// RemoveParticipantFromTeam is the moderation counterpart to leave/kick. A
// captain cannot be removed silently: transfer the captaincy or disband the
// team first, which keeps event_teams.captain_id and participant roles aligned.
func (u *EventUseCase) RemoveParticipantFromTeam(ctx context.Context, eventID, teamID, userID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	teams, participants := eventTeamRepo.New(txRepo), participantRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	participant, err := participants.Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.TeamID == nil || *participant.TeamID != teamID {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if team.IsCaptain(userID) {
		return eventTeamModel.ErrEventTeamCaptainMustTransfer.Err()
	}
	// Moderators and administrators obey the same rule as everyone: taking a
	// member out of a formed team removes them from the event, never back to a
	// teamless state where they could join another team.
	formed, err := teamFormedNow(txCtx, txRepo, eventID, team, time.Now())
	if err != nil {
		return err
	}
	if affected, removeErr := teams.TryRemoveMember(txCtx, eventID, teamID, time.Now()); removeErr != nil {
		return model.ErrPlatform.WithError(removeErr).WithMessage("Failed to remove team member").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if affected, clearErr := participants.ClearTeam(txCtx, eventID, userID, teamID); clearErr != nil {
		return model.ErrPlatform.WithError(clearErr).WithMessage("Failed to clear participant team").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if formed {
		if err = removeFromEvent(txCtx, participants, participant, time.Now()); err != nil {
			return err
		}
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, time.Now()); err != nil {
		return err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionParticipantRemoved,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID,
		Before: eventJournalModel.Facts{"team_id": teamID}, After: eventJournalModel.Facts{"left_event": formed}}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remove team member").Err()
	}
	u.dropMemberLabClient(ctx, eventID, teamID, userID)
	return nil
}

// DeleteManagedTeam disbands a team at the moderator's request. The
// database's foreign key detaches every member atomically. Individual events
// retain their universal single-member teams and cannot use this operation.
func (u *EventUseCase) DeleteManagedTeam(ctx context.Context, eventID, teamID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation != nil && *config.Participation == eventConfigModel.ParticipationIndividual {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	// Disbanding detaches every member, which would free them to join another
	// team, so it follows the member lock (an empty team may still go).
	team, err := eventTeamRepo.New(txRepo).GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if team.MemberCount > 0 {
		if formed, formedErr := teamFormedNow(txCtx, txRepo, eventID, team, time.Now()); formedErr != nil {
			return formedErr
		} else if formed {
			return eventTeamModel.ErrEventTeamSwitchLocked.Err()
		}
	}
	if _, err = labBindingRepo.New(txRepo).QueueTeamCleanup(txCtx, teamID, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to queue laboratory group cleanup").Err()
	}
	if affected, deleteErr := eventTeamRepo.New(txRepo).Delete(txCtx, eventID, teamID); deleteErr != nil {
		return model.ErrPlatform.WithError(deleteErr).WithMessage("Failed to delete event team").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamDeleted,
		ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID,
		Before: eventJournalModel.Facts{"members": int(team.MemberCount)}}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete event team").Err()
	}
	u.wakeLabCleanup(ctx)
	return nil
}

// TransferManagedTeamCaptaincy moves captaincy without requiring the prior captain to be the caller. The new
// captain is a member of the team, or a person with a pending invitation to it (who takes the seat on accepting).
// A captain who is still a pending invitee has no seat to give up.
func (u *EventUseCase) TransferManagedTeamCaptaincy(ctx context.Context, eventID, teamID, newCaptainID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	teams, participants := eventTeamRepo.New(txRepo), participantRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	newCaptain, err := participants.Get(txCtx, eventID, newCaptainID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get new team captain").Err()
	}
	seated := newCaptain.TeamID != nil && *newCaptain.TeamID == teamID &&
		newCaptain.TeamRole != nil &&
		*newCaptain.TeamRole == participantModel.TeamRoleMember
	invitee := newCaptain.Status == participantModel.StatusPending && newCaptain.Invited &&
		newCaptain.InvitedToTeam &&
		newCaptain.InvitedTeamID != nil &&
		*newCaptain.InvitedTeamID == teamID
	if !seated && !invitee {
		return eventTeamModel.ErrEventTeamCaptainInvalid.Err()
	}
	previousCaptainID, expected := team.CaptainID, team.UpdatedAt
	if err = team.TransferCaptain(newCaptainID, previousCaptainID, time.Now()); err != nil {
		return err
	}
	if affected, updateErr := teams.Update(txCtx, team, expected); updateErr != nil {
		return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to transfer team captaincy").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	previous, err := participants.Get(txCtx, eventID, previousCaptainID)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return model.ErrPlatform.WithError(err).
			WithMessage("Failed to get previous team captain").
			Err()
	}
	if err == nil && previous.TeamID != nil && *previous.TeamID == teamID {
		if affected, roleErr := participants.SetTeamRole(
			txCtx,
			eventID,
			previousCaptainID,
			teamID,
			participantModel.TeamRoleMember,
		); roleErr != nil {
			return model.ErrPlatform.WithError(roleErr).
				WithMessage("Failed to demote previous team captain").
				Err()
		} else if affected == 0 {
			return eventTeamModel.ErrEventTeamCaptainRequired.Err()
		}
	}
	if seated {
		if affected, roleErr := participants.SetTeamRole(
			txCtx,
			eventID,
			newCaptainID,
			teamID,
			participantModel.TeamRoleCaptain,
		); roleErr != nil {
			return model.ErrPlatform.WithError(roleErr).
				WithMessage("Failed to promote new team captain").
				Err()
		} else if affected == 0 {
			return eventTeamModel.ErrEventTeamCaptainInvalid.Err()
		}
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamCaptain,
		ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID,
		Before: eventJournalModel.Facts{"captain_id": previousCaptainID}, After: eventJournalModel.Facts{"captain_id": newCaptainID}}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to transfer team captaincy").Err()
	}
	return nil
}

// GetOwnTeam returns the caller's team and their role in an explicitly
// selected event. A participant without a team receives the ordinary domain
// not-found result rather than another event's team.
func (u *EventUseCase) GetOwnTeam(ctx context.Context, eventID, userID uuid.UUID) (OwnTeamView, error) {
	participant, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnTeamView{}, participantModel.ErrParticipantNotFound.Err()
		}
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.TeamID == nil || participant.TeamRole == nil {
		return OwnTeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
	}
	// A person playing for the hidden team of the organisers has no participant row to find the team by.
	hiddenTeam, organiser := participantModel.HiddenTeamOf(ctx, eventID, userID)
	var team eventTeamModel.EventTeam
	if organiser {
		team, err = u.teams.GetByID(ctx, eventID, hiddenTeam)
	} else {
		team, err = u.teams.GetForParticipant(ctx, eventID, userID)
	}
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnTeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get participant event team").Err()
	}
	fields, err := u.teams.GetExtraFields(ctx, eventID, team.ID)
	if err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get own team fields").Err()
	}
	// Participants see no staff-only fields; the required ones they still
	// owe are listed when the organizer asked every team for them.
	missing := []string{}
	erasedByTeam, err := u.teams.ErasedFields(ctx, eventID)
	if err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get own team fields").Err()
	}
	erasedFields := erasedByTeam[team.ID]
	teamForm, formErr := u.teams.GetFieldConfig(ctx, eventID)
	if formErr == nil {
		fields = teamForm.AnswersForParticipant(fields)
		missing = withoutErased(missingRequired(teamForm, fields), erasedFields)
		// The answers to a sensitive question of the team belong to the captain who gave them: members do not read them.
		if !team.IsCaptain(userID) {
			fields = eventContentModel.WithoutSensitiveAnswers(fields, teamForm.Document.SensitiveKeys())
		}
	} else if !repositoryTools.IsObjectNotFoundError(formErr) && formErr != pgx.ErrNoRows {
		return OwnTeamView{}, model.ErrPlatform.WithError(formErr).WithMessage("Failed to get team fields").Err()
	} else {
		fields = map[string]any{}
	}
	admitted, err := u.teams.Admitted(ctx, eventID, team.ID)
	if err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team admission").Err()
	}
	config, err := u.GetEventConfig(ctx, eventID)
	if err != nil {
		return OwnTeamView{}, err
	}
	minTeamSize, err := u.teams.MinTeamSize(ctx, eventID)
	if err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	name, err := u.teamPublicName(ctx, eventID, team)
	if err != nil {
		return OwnTeamView{}, err
	}
	// Only the captain shares the join link; members never receive the code.
	joinCode, joinCodeExpiresAt := "", (*time.Time)(nil)
	if team.IsCaptain(userID) {
		joinCode, joinCodeExpiresAt = team.JoinCode, team.JoinCodeExpiresAt
	}
	formedAt := team.FormedAt
	switch {
	case formedAt == nil:
		if formedAt, err = u.autoFormedAt(ctx, eventID); err != nil {
			return OwnTeamView{}, err
		}
	case !admitted:
		clock, clockErr := u.teamClock(ctx, eventID)
		if clockErr != nil {
			return OwnTeamView{}, clockErr
		}
		if !clock.started {
			formedAt = nil
		}
	}
	canAppeal, err := u.canAppeal(ctx, eventID, team.ID)
	if err != nil {
		return OwnTeamView{}, err
	}
	if organiser {
		// The hidden team has no invitations, appeals or fields to fill, and its members are those who hold the right.
		members, rosterErr := u.organisersRoster(ctx, eventID, userID, hiddenTeam)
		if rosterErr != nil {
			return OwnTeamView{}, rosterErr
		}
		team.MemberCount, missing, canAppeal = int32(len(members)), []string{}, false
		joinCode, joinCodeExpiresAt, name = "", nil, usertext.ModeratorsTeamName
	}
	return OwnTeamView{CanAppeal: canAppeal, Formed: formedAt != nil, FormedAt: formedAt, ID: team.ID, Name: name, JoinCode: joinCode, JoinCodeExpiresAt: joinCodeExpiresAt, CaptainID: team.CaptainID, MemberCount: team.MemberCount, ExtraFields: fields, ErasedFields: erasedFields, Role: *participant.TeamRole,
		Admitted: admitted, MinTeamSize: minTeamSize, MaxTeamSize: config.MaxTeamSize,
		MissingFields: missing, BlockingFields: blocksSubmissions(teamForm, missing), Notice: standingNotice(standingOf(team))}, nil
}

// standingNotice is the one neutral line a team sees on its own page when the jury suspended or excluded it. Others see nothing.
func standingNotice(s taskAccessModel.Standing) string {
	switch s {
	case taskAccessModel.StandingSuspended:
		return usertext.FairPlayTeamSuspended
	case taskAccessModel.StandingExcluded:
		return usertext.FairPlayTeamExcluded
	}
	return ""
}

// ListTeams returns an event-scoped cursor page for administration. Join
// codes never appear in this management view. Members and pending
// invitations of every listed team are loaded in two batch queries.
func (u *EventUseCase) ListTeams(ctx context.Context, filter ListTeamsFilter) (TeamsListResult, error) {
	limit := filter.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	cursorCreatedAt, cursorID := cursorSentinelTime, maxUUID
	if filter.Cursor != uuid.Nil {
		if team, err := u.teams.GetByID(ctx, filter.EventID, filter.Cursor); err == nil {
			cursorCreatedAt, cursorID = team.CreatedAt, team.ID
		}
	}
	admission := int32(-1)
	if filter.Admitted != nil {
		admission = 0
		if *filter.Admitted {
			admission = 1
		}
	}
	rows, err := u.teams.List(ctx, filter.EventID, filter.Search, admission, answerFiltersJSON(filter.Fields), cursorCreatedAt, cursorID, int32(limit+1))
	if err != nil {
		return TeamsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event teams").Err()
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	minTeamSize, err := u.teams.MinTeamSize(ctx, filter.EventID)
	if err != nil {
		return TeamsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	autoFormed, err := u.teamClock(ctx, filter.EventID)
	if err != nil {
		return TeamsListResult{}, err
	}
	items, err := buildTeamViews(ctx, u.participants, filter.EventID, rows, minTeamSize, autoFormed)
	if err != nil {
		return TeamsListResult{}, err
	}
	if err = fillErasedFields(ctx, u.teams, filter.EventID, items); err != nil {
		return TeamsListResult{}, err
	}
	var next uuid.UUID
	if hasMore && len(items) > 0 {
		next = items[len(items)-1].ID
	}
	total, err := u.teams.CountMatching(ctx, filter.EventID, filter.Search, admission, answerFiltersJSON(filter.Fields))
	if err != nil {
		return TeamsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count event teams").Err()
	}
	return TeamsListResult{Teams: items, NextCursor: next, HasMore: hasMore, Total: total}, nil
}

// fillErasedFields puts on the views the team questions whose answers were removed after their retention period.
func fillErasedFields(ctx context.Context, teams interface {
	ErasedFields(context.Context, uuid.UUID) (map[uuid.UUID][]string, error)
}, eventID uuid.UUID, views []TeamView) error {
	erased, err := teams.ErasedFields(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get team fields").Err()
	}
	for i := range views {
		views[i].ErasedFields = erased[views[i].ID]
	}
	return nil
}

// buildTeamViews composes the moderator team views: aggregate, answers,
// admission, members (real name + pseudonym) and pending invitations.
func buildTeamViews(
	ctx context.Context,
	participants *participantRepo.Repository,
	eventID uuid.UUID,
	rows []eventTeamRepo.ListedTeam,
	minTeamSize int32,
	clock teamClock,
) ([]TeamView, error) {
	teamIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		teamIDs = append(teamIDs, row.Team.ID)
	}
	members := map[uuid.UUID][]TeamMemberView{}
	invitations := map[uuid.UUID][]TeamInvitationView{}
	if len(teamIDs) > 0 {
		memberRows, err := participants.TeamMembers(ctx, eventID, teamIDs)
		if err != nil {
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list team members").Err()
		}
		for _, m := range memberRows {
			members[m.TeamID] = append(members[m.TeamID], TeamMemberView{UserID: m.UserID, Name: strings.TrimSpace(m.FirstName + " " + m.LastName), Email: m.Email, Pseudonym: m.Pseudonym, Role: m.Role, LastSeenAt: m.LastSeenAt, LastLabAt: m.LastLabAt})
		}
		invitationRows, err := participants.PendingTeamInvitations(ctx, eventID, teamIDs)
		if err != nil {
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list team invitations").Err()
		}
		for _, i := range invitationRows {
			invitations[i.TeamID] = append(
				invitations[i.TeamID],
				TeamInvitationView{
					UserID:                        i.UserID,
					Email:                         i.Email,
					CreatedAt:                     i.CreatedAt,
					InvitationSentAt:              i.InvitationSentAt,
					InvitationExpired:             clock.invitationExpired,
					InvitationAwaitingPublication: clock.invitationAwaitingPublication,
				},
			)
		}
	}
	items := make([]TeamView, 0, len(rows))
	for _, row := range rows {
		team := row.Team
		teamMembers, teamInvitations := members[team.ID], invitations[team.ID]
		if teamMembers == nil {
			teamMembers = []TeamMemberView{}
		}
		if teamInvitations == nil {
			teamInvitations = []TeamInvitationView{}
		}
		formedAt := team.FormedAt
		if formedAt == nil {
			formedAt = clock.autoFormedAt
		}
		items = append(items, TeamView{
			// A formed team outside the limits is open again until the start: FormedAt stays, Formed does not.
			FormedAt: formedAt, Formed: formedAt != nil && (row.Admitted || clock.started),
			ID: team.ID, Name: team.Name, CaptainID: team.CaptainID, Hidden: team.Hidden, MemberCount: team.MemberCount,
			ExtraFields: row.ExtraFields, FieldsMissing: row.FieldsMissing, CreatedAt: team.CreatedAt, Members: teamMembers, PendingInvitations: teamInvitations,
			Admitted: row.Admitted, AdmittedManually: team.AdmittedManually, MinTeamSize: minTeamSize,
			CaptainPending: captainPending(team.CaptainID, teamInvitations), Standing: string(standingOf(team)),
		})
	}
	return items, nil
}

// captainPending reports a captain named from a still pending invitation.
func captainPending(captainID uuid.UUID, invitations []TeamInvitationView) bool {
	for _, invitation := range invitations {
		if invitation.UserID == captainID {
			return true
		}
	}
	return false
}

// managedTeamView re-reads one team inside the caller's unit of work and
// returns the same shape as ListTeams.
func managedTeamView(ctx context.Context, repo IRepository, eventID uuid.UUID, team eventTeamModel.EventTeam) (TeamView, error) {
	teams := eventTeamRepo.New(repo)
	fields, err := teams.GetExtraFields(ctx, eventID, team.ID)
	if err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team fields").Err()
	}
	admitted, err := teams.Admitted(ctx, eventID, team.ID)
	if err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team admission").Err()
	}
	minTeamSize, err := teams.MinTeamSize(ctx, eventID)
	if err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	if fields == nil {
		fields = map[string]any{}
	}
	autoFormed, err := teamClockOf(ctx, repo, eventID)
	if err != nil {
		return TeamView{}, err
	}
	views, err := buildTeamViews(ctx, participantRepo.New(repo), eventID, []eventTeamRepo.ListedTeam{{Team: team, ExtraFields: fields, Admitted: admitted}}, minTeamSize, autoFormed)
	if err != nil {
		return TeamView{}, err
	}
	if err = fillErasedFields(ctx, eventTeamRepo.New(repo), eventID, views); err != nil {
		return TeamView{}, err
	}
	return views[0], nil
}

// GetTeamProfile is the organizer's read-only view of one team: roster,
// captain, admission status, form answers and its results. Results are nil
// for a team the scoreboard does not list.
func (u *EventUseCase) GetTeamProfile(ctx context.Context, eventID, teamID uuid.UUID) (TeamProfileView, error) {
	team, err := u.teams.GetByID(ctx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamProfileView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return TeamProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	fields, err := u.teams.GetExtraFields(ctx, eventID, team.ID)
	if err != nil {
		return TeamProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team fields").Err()
	}
	if fields == nil {
		fields = map[string]any{}
	}
	admitted, err := u.teams.Admitted(ctx, eventID, team.ID)
	if err != nil {
		return TeamProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team admission").Err()
	}
	minTeamSize, err := u.teams.MinTeamSize(ctx, eventID)
	if err != nil {
		return TeamProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	autoFormed, err := u.teamClock(ctx, eventID)
	if err != nil {
		return TeamProfileView{}, err
	}
	views, err := buildTeamViews(ctx, u.participants, eventID, []eventTeamRepo.ListedTeam{{Team: team, ExtraFields: fields, Admitted: admitted}}, minTeamSize, autoFormed)
	if err != nil {
		return TeamProfileView{}, err
	}
	if err = fillErasedFields(ctx, u.teams, eventID, views); err != nil {
		return TeamProfileView{}, err
	}
	results, err := u.GetManageResults(ctx, eventID)
	if err != nil {
		return TeamProfileView{}, err
	}
	profile := TeamProfileView{Team: views[0]}
	for i := range results.Teams {
		if results.Teams[i].TeamID == team.ID {
			profile.Results = &results.Teams[i]
			break
		}
	}
	return profile, nil
}

// SetTeamAdmission records the moderator's manual admission ("admitted
// manually"). It is valid at any time, including after the start.
func (u *EventUseCase) SetTeamAdmission(ctx context.Context, eventID, teamID uuid.UUID, admittedManually bool) (TeamView, error) {
	if u.uow == nil {
		return TeamView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return TeamView{}, err
	}
	defer unit.Restore()
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return TeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if team.Individual {
		return TeamView{}, eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	if err = u.admitTeamInTransaction(txCtx, txRepo, eventID, &team, admittedManually, time.Now()); err != nil {
		return TeamView{}, err
	}
	view, err := managedTeamView(txCtx, txRepo, eventID, team)
	if err != nil {
		return TeamView{}, err
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, time.Now()); err != nil {
		return TeamView{}, err
	}
	// Admission is part of the results visibility rule.
	if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	if err = unit.Save(); err != nil {
		return TeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update team admission").Err()
	}
	return view, nil
}

// UpdateOwnTeamFields lets the captain change the team-field answers that the
// organizer marked editable, until the event finishes.
func (u *EventUseCase) UpdateOwnTeamFields(ctx context.Context, eventID, teamID, userID uuid.UUID, fields map[string]any) (OwnTeamView, error) {
	if u.uow == nil {
		return OwnTeamView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return OwnTeamView{}, err
	}
	defer unit.Restore()
	e, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnTeamView{}, eventModel.ErrEventNotFound.Err()
		}
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	status := e.Lifecycle.Status(time.Now())
	if status == eventModel.LifecycleFinished || status == eventModel.LifecycleWithdrawn {
		return OwnTeamView{}, eventTeamModel.ErrEventTeamFieldsLocked.Err()
	}
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnTeamView{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if err = requireCaptainOfTeam(txCtx, participantRepo.New(txRepo), team, eventID, userID); err != nil {
		return OwnTeamView{}, err
	}
	form, err := teams.GetFieldConfig(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || err == pgx.ErrNoRows {
			return OwnTeamView{}, eventTeamModel.ErrEventTeamFieldsInvalid.WithMessage("Team fields are not configured").Err()
		}
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team fields").Err()
	}
	editable := map[string]bool{}
	for _, block := range form.Document.Blocks {
		if block.Type == "field" {
			editable[block.Key] = block.Editable
		}
	}
	current, err := teams.GetExtraFields(txCtx, eventID, teamID)
	if err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team fields").Err()
	}
	// A field the team has not filled yet (a new required one) can be filled
	// once even when it is not editable; staff-only fields never.
	staff := form.StaffKeys()
	for key := range editable {
		if !staff[key] && !editable[key] && emptyAnswer(current[key]) {
			editable[key] = true
		}
	}
	merged := make(map[string]any, len(current)+len(fields))
	for key, value := range current {
		merged[key] = value
	}
	for key, value := range fields {
		allowed, known := editable[key]
		if !known {
			return OwnTeamView{}, eventTeamModel.ErrEventTeamFieldsInvalid.WithMessage("Unknown team field: " + key).Err()
		}
		if !allowed {
			return OwnTeamView{}, eventTeamModel.ErrEventTeamFieldNotEditable.Err()
		}
		merged[key] = value
	}
	bound, err := validateTeamFieldAnswersKeeping(txCtx, txRepo, eventID, userID, teamID, merged, false, current)
	if err != nil {
		return OwnTeamView{}, err
	}
	bound.values = form.KeepStaffAnswers(current, bound.values)
	if err = saveTeamFields(txCtx, txRepo, eventID, teamID, bound); err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save team fields").Err()
	}
	if err = bound.attach(txCtx, eventAnswerFileRepo.New(txRepo), eventID, eventFormModel.AnswerScopeTeam, teamID); err != nil {
		return OwnTeamView{}, err
	}
	if err = unit.Save(); err != nil {
		return OwnTeamView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save team fields").Err()
	}
	return u.GetOwnTeam(ctx, eventID, userID)
}

// CreateTeam creates a competing unit and assigns its approved creator as
// captain. LockEventForTeamChange serializes the maxTeams check per event.
func (u *EventUseCase) CreateTeam(ctx context.Context, eventID, userID uuid.UUID, name string) error {
	return u.CreateTeamWithFields(ctx, eventID, userID, name, nil)
}

func (u *EventUseCase) CreateTeamWithFields(ctx context.Context, eventID, userID uuid.UUID, name string, fields map[string]any) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if _, err = txRepo.LockEventForTeamChange(txCtx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock event for team creation").Err()
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	if err := rosterOpen(txCtx, txRepo, eventID, time.Now()); err != nil {
		return err
	}
	if config.MaxTeams != nil {
		count, countErr := txRepo.CountEventTeams(txCtx, eventID)
		if countErr != nil {
			return model.ErrPlatform.WithError(countErr).WithMessage("Failed to count event teams").Err()
		}
		if count >= int64(*config.MaxTeams) {
			return eventTeamModel.ErrEventTeamFull.Err()
		}
	}
	participant, err := participantRepo.New(txRepo).Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.Status != participantModel.StatusApproved {
		return participantModel.ErrParticipantNotApproved.Err()
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, userID, eventFormModel.CapabilityTeamJoinOrCreate); err != nil {
		return err
	}
	if participant.TeamID != nil {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	bound, err := validateTeamFieldAnswers(txCtx, txRepo, eventID, userID, uuid.Nil, fields, false)
	if err != nil {
		return err
	}
	now := time.Now()
	team, err := eventTeamModel.New(eventID, userID, name, uuid.Must(uuid.NewV4()).String(), now)
	if err != nil {
		return err
	}
	created, err := eventTeamRepo.New(txRepo).Create(txCtx, team)
	if err != nil {
		if creator, ok := repositoryTools.UniqueViolationError(err, eventTeamModel.ErrEventTeamExists); ok {
			return creator.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to create event team").Err()
	}
	if len(bound.values) > 0 {
		if err = saveTeamFields(txCtx, txRepo, eventID, created.ID, bound); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to save team fields").Err()
		}
		if err = bound.attach(txCtx, eventAnswerFileRepo.New(txRepo), eventID, eventFormModel.AnswerScopeTeam, created.ID); err != nil {
			return err
		}
	}
	if err = participant.AssignTeam(created.ID, participantModel.TeamRoleCaptain); err != nil {
		return err
	}
	if affected, assignErr := participantRepo.New(txRepo).AssignTeam(txCtx, participant); assignErr != nil || affected == 0 {
		if assignErr != nil {
			return model.ErrPlatform.WithError(assignErr).WithMessage("Failed to assign team captain").Err()
		}
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, created.ID, now); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to create event team").Err()
	}
	return nil
}

// LeaveTeam removes a non-captain participant from their own team. A captain
// must first transfer captaincy, which prevents a team from losing its only
// authority while preserving the universal team aggregate.
func (u *EventUseCase) LeaveTeam(ctx context.Context, eventID, userID uuid.UUID) error {
	return u.removeTeamMember(ctx, eventID, userID, userID, false)
}

// KickTeamMember lets the captain remove another non-captain participant from
// the same team. Both the caller and target are resolved in the requested
// event, so neither an arbitrary team ID nor a foreign event can be used.
func (u *EventUseCase) KickTeamMember(ctx context.Context, eventID, captainID, userID uuid.UUID) error {
	return u.removeTeamMember(ctx, eventID, captainID, userID, true)
}

// DisbandTeam removes a team at the captain's explicit request. PostgreSQL's
// ON DELETE SET NULL detaches all members in the same transaction. Individual
// participation deliberately cannot disband: its team is the participant's
// required universal competing unit.
func (u *EventUseCase) DisbandTeam(ctx context.Context, eventID, teamID, captainID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation != nil && *config.Participation == eventConfigModel.ParticipationIndividual {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	rosterEvent, err := openRosterEvent(txCtx, txRepo, eventID, time.Now())
	if err != nil {
		return err
	}
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if err = requireCaptainOfTeam(txCtx, participantRepo.New(txRepo), team, eventID, captainID); err != nil {
		return err
	}
	// Disbanding detaches every member, which would free them to join another
	// team, so a formed team cannot be disbanded.
	if closed, closedErr := teamClosed(txCtx, txRepo, eventID, team, rosterEvent.Lifecycle, time.Now()); closedErr != nil {
		return closedErr
	} else if closed {
		return eventTeamModel.ErrEventTeamSwitchLocked.Err()
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, captainID, eventFormModel.CapabilityTeamManage); err != nil {
		return err
	}
	if _, err = labBindingRepo.New(txRepo).QueueTeamCleanup(txCtx, teamID, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to queue laboratory group cleanup").Err()
	}
	if affected, deleteErr := teams.Delete(txCtx, eventID, teamID); deleteErr != nil {
		return model.ErrPlatform.WithError(deleteErr).WithMessage("Failed to disband event team").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to disband event team").Err()
	}
	u.wakeLabCleanup(ctx)
	return nil
}

// RenameTeam lets only the current captain change their team's display name.
func (u *EventUseCase) RenameTeam(ctx context.Context, eventID, teamID, userID uuid.UUID, name string) error {
	return u.mutateCaptainTeam(ctx, eventID, teamID, userID, func(team *eventTeamModel.EventTeam, _ eventModel.Event, now time.Time) error {
		return team.Rename(name, userID, now)
	})
}

// RegenerateTeamJoinCode invalidates the old join link and replaces it with a
// fresh UUID-backed value that lives as long as the captain chose. The caller
// never supplies the secret.
func (u *EventUseCase) RegenerateTeamJoinCode(ctx context.Context, eventID, teamID, userID uuid.UUID, expiry eventTeamModel.JoinCodeExpiry) error {
	return u.mutateCaptainTeam(ctx, eventID, teamID, userID, func(team *eventTeamModel.EventTeam, event eventModel.Event, now time.Time) error {
		expiresAt, err := expiry.ExpiresAt(now, event.Lifecycle.StartAt)
		if err != nil {
			return err
		}
		return team.RegenerateJoinCode(uuid.Must(uuid.NewV4()).String(), expiresAt, userID, now)
	})
}

// TransferTeamCaptaincy moves captain authority to another member of the same
// team. Team ownership and both membership roles are written in one unit of
// work, so readers cannot observe a permanent split-brain captain state.
func (u *EventUseCase) TransferTeamCaptaincy(ctx context.Context, eventID, teamID, captainID, newCaptainID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	rosterEvent, err := openRosterEvent(txCtx, txRepo, eventID, time.Now())
	if err != nil {
		return err
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, captainID, eventFormModel.CapabilityTeamManage); err != nil {
		return err
	}
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	// A formed team keeps its captain; only the organizers move the captaincy.
	if closed, closedErr := teamClosed(txCtx, txRepo, eventID, team, rosterEvent.Lifecycle, time.Now()); closedErr != nil {
		return closedErr
	} else if closed {
		return eventTeamModel.ErrEventTeamFormed.Err()
	}
	members := participantRepo.New(txRepo)
	newCaptain, err := members.Get(txCtx, eventID, newCaptainID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get new team captain").Err()
	}
	if newCaptain.TeamID == nil || *newCaptain.TeamID != teamID || newCaptain.TeamRole == nil || *newCaptain.TeamRole != participantModel.TeamRoleMember {
		return eventTeamModel.ErrEventTeamCaptainInvalid.Err()
	}
	expectedUpdatedAt := team.UpdatedAt
	if err = team.TransferCaptain(newCaptainID, captainID, time.Now()); err != nil {
		return err
	}
	if affected, updateErr := teams.Update(txCtx, team, expectedUpdatedAt); updateErr != nil {
		return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to transfer team captaincy").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	if affected, roleErr := members.SetTeamRole(txCtx, eventID, captainID, teamID, participantModel.TeamRoleMember); roleErr != nil {
		return model.ErrPlatform.WithError(roleErr).WithMessage("Failed to demote previous team captain").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamCaptainRequired.Err()
	}
	if affected, roleErr := members.SetTeamRole(txCtx, eventID, newCaptainID, teamID, participantModel.TeamRoleCaptain); roleErr != nil {
		return model.ErrPlatform.WithError(roleErr).WithMessage("Failed to promote new team captain").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamCaptainInvalid.Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to transfer team captaincy").Err()
	}
	return nil
}

// requireCaptainOfTeam is the captain gate of every captain-only action: the
// team names the person as its captain AND the person is still an approved
// participant of that very team. A captain a moderator rejected or moved keeps
// the captain_id on the team but none of the rights.
func requireCaptainOfTeam(ctx context.Context, participants *participantRepo.Repository, team eventTeamModel.EventTeam, eventID, userID uuid.UUID) error {
	if !team.IsCaptain(userID) {
		return eventTeamModel.ErrEventTeamCaptainRequired.Err()
	}
	p, err := participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamCaptainRequired.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status != participantModel.StatusApproved || p.TeamID == nil || *p.TeamID != team.ID {
		return eventTeamModel.ErrEventTeamCaptainRequired.Err()
	}
	return nil
}

func (u *EventUseCase) mutateCaptainTeam(ctx context.Context, eventID, teamID, userID uuid.UUID, mutate func(*eventTeamModel.EventTeam, eventModel.Event, time.Time) error) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	event, err := openRosterEvent(txCtx, txRepo, eventID, time.Now())
	if err != nil {
		return err
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, userID, eventFormModel.CapabilityTeamManage); err != nil {
		return err
	}
	team, err := eventTeamRepo.New(txRepo).GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	if err = requireCaptainOfTeam(txCtx, participantRepo.New(txRepo), team, eventID, userID); err != nil {
		return err
	}
	// A formed team is fixed: no new name and no new join link.
	if closed, closedErr := teamClosed(txCtx, txRepo, eventID, team, event.Lifecycle, time.Now()); closedErr != nil {
		return closedErr
	} else if closed {
		return eventTeamModel.ErrEventTeamFormed.Err()
	}
	expectedUpdatedAt := team.UpdatedAt
	if err = mutate(&team, event, time.Now()); err != nil {
		return err
	}
	if affected, updateErr := eventTeamRepo.New(txRepo).Update(txCtx, team, expectedUpdatedAt); updateErr != nil {
		return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to update event team").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to update event team").Err()
	}
	return nil
}

func (u *EventUseCase) removeTeamMember(ctx context.Context, eventID, actorID, targetID uuid.UUID, kicked bool) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	rosterEvent, err := openRosterEvent(txCtx, txRepo, eventID, time.Now())
	if err != nil {
		return err
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, actorID, eventFormModel.CapabilityTeamManage); err != nil {
		return err
	}
	participants := participantRepo.New(txRepo)
	target, err := participants.Get(txCtx, eventID, targetID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if target.TeamID == nil || target.TeamRole == nil {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	team, err := eventTeamRepo.New(txRepo).GetByID(txCtx, eventID, *target.TeamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	// Read before the roster changes: a removal may bring an open team back within the limits.
	closed, err := teamClosed(txCtx, txRepo, eventID, team, rosterEvent.Lifecycle, time.Now())
	if err != nil {
		return err
	}
	// The captain's kick from a formed team is hidden: it answers as if it did not
	// exist. Removing someone from a formed team will go through the organizers
	// (BACKLOG); the formed-team branch below is kept for that.
	if kicked && closed {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	if target.TeamRole != nil && *target.TeamRole == participantModel.TeamRoleCaptain {
		return eventTeamModel.ErrEventTeamCaptainMustTransfer.Err()
	}
	// A formed team has a closed roster: a member cannot walk out of it alone (the team could fall below the
	// event minimum, and the person could not come back). The captain's kick and the organizers' removal stay.
	if !kicked && closed {
		return eventTeamModel.ErrEventTeamLeaveLocked.Err()
	}
	if kicked {
		actor, actorErr := participants.Get(txCtx, eventID, actorID)
		if actorErr != nil {
			if repositoryTools.IsObjectNotFoundError(actorErr) {
				return participantModel.ErrParticipantNotFound.Err()
			}
			return model.ErrPlatform.WithError(actorErr).WithMessage("Failed to get team captain").Err()
		}
		if actor.TeamID == nil || *actor.TeamID != team.ID || !team.IsCaptain(actorID) {
			return eventTeamModel.ErrEventTeamCaptainRequired.Err()
		}
	}
	if affected, removeErr := eventTeamRepo.New(txRepo).TryRemoveMember(txCtx, eventID, team.ID, time.Now()); removeErr != nil {
		return model.ErrPlatform.WithError(removeErr).WithMessage("Failed to update event team size").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if affected, clearErr := participants.ClearTeam(txCtx, eventID, targetID, team.ID); clearErr != nil {
		return model.ErrPlatform.WithError(clearErr).WithMessage("Failed to remove event team member").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	// Leaving or being kicked from a formed team is leaving the event: the
	// person cannot end up in another team.
	if closed {
		if err = removeFromEvent(txCtx, participants, target, time.Now()); err != nil {
			return err
		}
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, team.ID, time.Now()); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remove event team member").Err()
	}
	u.dropMemberLabClient(ctx, eventID, team.ID, targetID)
	return nil
}

// teamClosed says whether the roster of a loaded team is closed to its own people. A formed team is closed, except
// before the start while its size is outside the event's limits: then it is open again, and closed again by itself
// as soon as it fits. Read it before the roster changes.
func teamClosed(ctx context.Context, repo IRepository, eventID uuid.UUID, team eventTeamModel.EventTeam, lifecycle eventModel.Lifecycle, now time.Time) (bool, error) {
	formsAtStart := lifecycle.FormsTeamsAtStart(now)
	if !team.Formed(formsAtStart) || formsAtStart || lifecycle.HasStarted(now) {
		return team.Formed(formsAtStart), nil
	}
	fits, err := eventTeamRepo.New(repo).Admitted(ctx, eventID, team.ID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get team admission").Err()
	}
	return fits, nil
}

// teamFormedNow is teamClosed for a caller that has not read the event.
func teamFormedNow(ctx context.Context, repo IRepository, eventID uuid.UUID, team eventTeamModel.EventTeam, now time.Time) (bool, error) {
	event, err := eventRepo.New(repo).GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, eventModel.ErrEventNotFound.Err()
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event for team formation").Err()
	}
	return teamClosed(ctx, repo, eventID, team, event.Lifecycle, now)
}

// removeFromEvent turns the removal of a member of a formed team into leaving
// the event: the approval is revoked, so the person cannot register again or
// join another team; only staff can bring them back.
func removeFromEvent(ctx context.Context, participants *participantRepo.Repository, p participantModel.Participant, now time.Time) error {
	p.RemoveFromEvent(now)
	if affected, err := participants.RemoveFromEvent(ctx, p); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remove participant from the event").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantNotFound.Err()
	}
	return nil
}

func rosterOpen(ctx context.Context, repo IRepository, eventID uuid.UUID, now time.Time) error {
	_, err := openRosterEvent(ctx, repo, eventID, now)
	return err
}

// openRosterEvent is rosterOpen that also hands back the event it checked.
func openRosterEvent(ctx context.Context, repo IRepository, eventID uuid.UUID, now time.Time) (eventModel.Event, error) {
	event, err := eventRepo.New(repo).GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.Event{}, eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return eventModel.Event{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event for team change").Err()
	}
	if !event.Lifecycle.RosterOpen(now) {
		return eventModel.Event{}, eventTeamModel.ErrEventTeamRosterLocked.Err()
	}
	return event, nil
}

func (u *EventUseCase) createIndividualTeamInTransaction(txCtx context.Context, txRepo IRepository, eventID, userID uuid.UUID) error {
	if _, err := txRepo.LockEventForTeamChange(txCtx, eventID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock event for individual team").Err()
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationIndividual {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	participant, err := participantRepo.New(txRepo).Get(txCtx, eventID, userID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get individual participant").Err()
	}
	if participant.Status != participantModel.StatusApproved {
		return participantModel.ErrParticipantNotApproved.Err()
	}
	if participant.TeamID != nil {
		return nil
	}
	// MaxTeams limits team mode only (hidden in individual settings), so it
	// never blocks an individual approval. The stored name is technical:
	// every read presents the participant's public name instead.
	now := time.Now()
	team, err := eventTeamModel.NewIndividual(eventID, userID, fmt.Sprintf("Solo-%s", userID.String()[:8]), uuid.Must(uuid.NewV4()).String(), now)
	if err != nil {
		return err
	}
	created, err := eventTeamRepo.New(txRepo).Create(txCtx, team)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to create individual event team").Err()
	}
	if err = participant.AssignTeam(created.ID, participantModel.TeamRoleCaptain); err != nil {
		return err
	}
	if affected, assignErr := participantRepo.New(txRepo).AssignTeam(txCtx, participant); assignErr != nil {
		return model.ErrPlatform.WithError(assignErr).WithMessage("Failed to assign individual event team").Err()
	} else if affected == 0 {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, created.ID, now); err != nil {
		return err
	}
	return nil
}

// FormOwnTeam is the captain's «confirm the roster»: from now on the roster is
// closed for good and the team gets its tasks, labs and VPN. It needs the
// event's minimum team size.
func (u *EventUseCase) FormOwnTeam(ctx context.Context, eventID, captainID uuid.UUID) error {
	p, err := u.participants.Get(ctx, eventID, captainID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status != participantModel.StatusApproved || p.TeamID == nil {
		return participantModel.ErrParticipantTeamInvalid.Err()
	}
	return u.formTeam(ctx, eventID, *p.TeamID, captainID)
}

// FormTeamsInput is the question the organizers answered before fixing rosters: what they were shown, and what they
// chose for the teams outside the size limits.
type FormTeamsInput struct {
	// TeamID asks about one team; nil is every regular team whose roster is still open.
	TeamID *uuid.UUID
	// Teams is how many open rosters the question counted, Outside which of them do not fit the size limits.
	Teams   int
	Outside []uuid.UUID
	// AdmitOutside fixes those too and admits them by hand; without it they are left as they are.
	AdmitOutside bool
}

// FormTeamsResult is how many rosters were fixed and how many teams outside the limits were left open.
type FormTeamsResult struct {
	Fixed   int
	Skipped int
}

// FormManagedTeams is the organizers' «fix the roster», of one team or of all, in one transaction. A team outside the
// size limits is fixed only when they asked for it, and is then admitted by hand so that it gets tasks and stands. The
// numbers are counted here: when they are not the ones the question showed, nothing is written.
func (u *EventUseCase) FormManagedTeams(ctx context.Context, eventID, moderatorID uuid.UUID, in FormTeamsInput) (FormTeamsResult, error) {
	var result FormTeamsResult
	if u.uow == nil {
		return result, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return result, err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return result, err
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return result, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return result, eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	now := time.Now()
	event, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		return result, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	teams := eventTeamRepo.New(txRepo)
	var open []eventTeamModel.EventTeam
	// Rosters that closed by themselves at the start leave nothing to fix.
	if !event.Lifecycle.FormsTeamsAtStart(now) {
		if open, err = teams.Unformed(txCtx, eventID); err != nil {
			return result, model.ErrPlatform.WithError(err).WithMessage("Failed to list open event teams").Err()
		}
	}
	if in.TeamID != nil {
		open = slices.DeleteFunc(open, func(team eventTeamModel.EventTeam) bool { return team.ID != *in.TeamID })
		if len(open) == 0 {
			return result, eventTeamModel.ErrEventTeamFormed.Err()
		}
	}
	minTeamSize, err := teams.MinTeamSize(txCtx, eventID)
	if err != nil {
		return result, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	outside := make(map[uuid.UUID]bool)
	for _, team := range open {
		if !team.Admitted(minTeamSize, config.MaxTeamSize) {
			outside[team.ID] = true
		}
	}
	if len(open) != in.Teams || len(outside) != len(in.Outside) || slices.ContainsFunc(in.Outside, func(id uuid.UUID) bool { return !outside[id] }) {
		return result, eventTeamModel.ErrEventTeamRosterChanged.Err()
	}
	var fixed []uuid.UUID
	admitted := false
	for _, team := range open {
		if outside[team.ID] && !in.AdmitOutside {
			result.Skipped++
			continue
		}
		if formed, formErr := teams.Form(txCtx, eventID, team.ID, &moderatorID, now); formErr != nil {
			return result, model.ErrPlatform.WithError(formErr).WithMessage("Failed to form event team").Err()
		} else if !formed {
			return result, eventTeamModel.ErrEventTeamFormed.Err()
		}
		if outside[team.ID] {
			full, getErr := teams.GetByID(txCtx, eventID, team.ID)
			if getErr != nil {
				return result, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event team").Err()
			}
			if err = u.admitTeamInTransaction(txCtx, txRepo, eventID, &full, true, now); err != nil {
				return result, err
			}
			admitted = true
		}
		if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, team.ID, now); err != nil {
			return result, err
		}
		fixed = append(fixed, team.ID)
	}
	result.Fixed = len(fixed)
	if admitted {
		// Admission is part of the results visibility rule.
		if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
			return result, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
	}
	if len(fixed) > 0 {
		entry := eventJournalModel.Entry{EventID: eventID, ActorID: moderatorID, Action: eventJournalModel.ActionTeamFormed,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, After: eventJournalModel.Facts{"teams_formed": len(fixed)}}
		if in.TeamID != nil {
			entry.ObjectType, entry.ObjectID, entry.After = eventJournalModel.ObjectTeam, *in.TeamID, eventJournalModel.Facts{"formed": true}
		}
		if err = u.journalEntry(txCtx, entry); err != nil {
			return result, err
		}
	}
	if err = unit.Save(); err != nil {
		return FormTeamsResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to form event teams").Err()
	}
	if len(fixed) == 0 {
		return result, nil
	}
	// The teams' prepared assignments open now instead of at the next engine pass.
	if err = u.publishAvailableChallenges(ctx, eventID); err != nil {
		return result, err
	}
	var errs []error
	for _, teamID := range fixed {
		if syncErr := u.requestLabAccessSyncAfterReady(ctx, teamID); syncErr != nil {
			errs = append(errs, syncErr)
		}
	}
	return result, errors.Join(errs...)
}

// admitTeamInTransaction sets the manual admission of a team and writes it to the journal.
func (u *EventUseCase) admitTeamInTransaction(ctx context.Context, repo IRepository, eventID uuid.UUID, team *eventTeamModel.EventTeam, admitted bool, now time.Time) error {
	teams := eventTeamRepo.New(repo)
	expected, was := team.UpdatedAt, team.AdmittedManually
	team.SetAdmittedManually(admitted, now)
	if affected, err := teams.Update(ctx, *team, expected); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to update team admission").Err()
	} else if affected == 0 {
		return eventTeamModel.ErrEventTeamNotFound.Err()
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTeamAdmission,
		ObjectType: eventJournalModel.ObjectTeam, ObjectID: team.ID,
		Before: eventJournalModel.Facts{"admitted_manually": was}, After: eventJournalModel.Facts{"admitted_manually": admitted}})
}

func (u *EventUseCase) formTeam(ctx context.Context, eventID, teamID, by uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = lockTeamRoster(txCtx, txRepo, eventID); err != nil {
		return err
	}
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil || *config.Participation != eventConfigModel.ParticipationTeam {
		return eventTeamModel.ErrEventTeamParticipationInvalid.Err()
	}
	now := time.Now()
	if err = rosterOpen(txCtx, txRepo, eventID, now); err != nil {
		return err
	}
	if err = requireTeamCapability(txCtx, txRepo, eventID, by, eventFormModel.CapabilityTeamManage); err != nil {
		return err
	}
	teams := eventTeamRepo.New(txRepo)
	team, err := teams.GetByID(txCtx, eventID, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventTeamModel.ErrEventTeamNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event team").Err()
	}
	event, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	minTeamSize, err := teams.MinTeamSize(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	config, err = eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if err = team.Form(by, false, minTeamSize, config.MaxTeamSize, event.Lifecycle.FormsTeamsAtStart(now), now); err != nil {
		return err
	}
	if formed, formErr := teams.Form(txCtx, eventID, teamID, &by, now); formErr != nil {
		return model.ErrPlatform.WithError(formErr).WithMessage("Failed to form event team").Err()
	} else if !formed {
		return eventTeamModel.ErrEventTeamFormed.Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, now); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to form event team").Err()
	}
	// The team's prepared assignments open now instead of at the next engine pass.
	if err = u.publishAvailableChallenges(ctx, eventID); err != nil {
		return err
	}
	return u.requestLabAccessSyncAfterReady(ctx, teamID)
}

// autoFormedAt is the moment every team of the event formed by itself (the start
// of an event without late join), nil while that has not happened or with late
// join, where only a confirmation forms a team.
func (u *EventUseCase) autoFormedAt(ctx context.Context, eventID uuid.UUID) (*time.Time, error) {
	return autoFormedFrom(u.events.GetByID(ctx, eventID))
}

// teamClock is what the moment says about a team list: when the teams formed by themselves, and whether the pending
// team invitations await the publication or have expired (the same rule for every invitation of one event).
type teamClock struct {
	autoFormedAt                  *time.Time
	started                       bool
	invitationExpired             bool
	invitationAwaitingPublication bool
}

func teamClockOf(ctx context.Context, repo IRepository, eventID uuid.UUID) (teamClock, error) {
	return teamClockFrom(eventRepo.New(repo).GetByID(ctx, eventID))
}

func (u *EventUseCase) teamClock(ctx context.Context, eventID uuid.UUID) (teamClock, error) {
	return teamClockFrom(u.events.GetByID(ctx, eventID))
}

func teamClockFrom(event eventModel.Event, err error) (teamClock, error) {
	formed, err := autoFormedFrom(event, err)
	if err != nil {
		return teamClock{}, err
	}
	now := time.Now()
	return teamClock{
		autoFormedAt:                  formed,
		started:                       event.Lifecycle.HasStarted(now),
		invitationAwaitingPublication: invitationAwaitingPublication(event, now),
		invitationExpired: invitationExpired(
			event,
			participantModel.Participant{InvitedToTeam: true},
			now,
		),
	}, nil
}

func autoFormedFrom(event eventModel.Event, err error) (*time.Time, error) {
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventModel.ErrEventNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event for team formation").Err()
	}
	if !event.Lifecycle.FormsTeamsAtStart(time.Now()) {
		return nil, nil
	}
	start := event.Lifecycle.StartAt
	return &start, nil
}

// lockTeamRoster serializes the changes of team rosters inside one event: join, assign, leave, kick, form and
// accepting a team invitation all start with it, so a join cannot slip into a team that is being formed, and a
// leave cannot be decided on a formation that is changing under it. The lock lasts until the transaction ends.
func lockTeamRoster(ctx context.Context, repo IRepository, eventID uuid.UUID) error {
	if _, err := repo.LockEventForTeamChange(ctx, eventID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock event team rosters").Err()
	}
	return nil
}
