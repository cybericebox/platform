package event

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventResultRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// GetResultsSettings is the moderator "results settings" read.
func (u *EventUseCase) GetResultsSettings(ctx context.Context, eventID uuid.UUID) (ResultsSettingsView, error) {
	// GetEventConfig self-heals a missing config row.
	if _, err := u.GetEventConfig(ctx, eventID); err != nil {
		return ResultsSettingsView{}, err
	}
	cfg, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	return u.resultsSettingsView(ctx, cfg)
}

// UpdateResultsSettings saves the results page settings and the scoreboard
// visibility; live clients reload since the freeze or the presentation moved.
func (u *EventUseCase) UpdateResultsSettings(ctx context.Context, eventID uuid.UUID, visibility eventConfigModel.Visibility, in eventConfigModel.ResultsSettings, by uuid.UUID) (ResultsSettingsView, error) {
	now := time.Now()
	// The window the freeze has to fit into. Read before the transaction.
	var start time.Time
	var finish *time.Time
	if in.FreezeEnabled {
		lifecycle, err := u.eventLifecycle(ctx, eventID)
		if err != nil {
			return ResultsSettingsView{}, err
		}
		if lifecycle.Configured {
			start = lifecycle.StartAt
		}
		finish = lifecycle.EffectiveFinishAt()
	}
	cfg, err := u.mutateEventConfigAs(ctx, eventID, eventJournalModel.ActionResultsSettings, func(c *eventConfigModel.EventConfig) error {
		if field := freezeOutsideEvent(c.Results, in, start, finish); field != "" {
			return eventConfigModel.ErrResultsSettingsInvalid.WithPublicContext("field", field).Err()
		}
		return c.SetResultsSettings(visibility, in, now, by)
	})
	if err != nil {
		return ResultsSettingsView{}, err
	}
	// The settings bind participants at once: the shared results read (which holds the config for a moment) is dropped.
	u.resultsCache.forget(eventID)
	if err = u.announceScoreboardReload(ctx, eventID, now); err != nil {
		return ResultsSettingsView{}, err
	}
	return u.resultsSettingsView(ctx, cfg)
}

// freezeOutsideEvent names the field of a freeze the event cannot hold, "" when it can: a freeze never starts before
// the event does or after its end, and an event without an end can only be frozen at a fixed time. Only a changed
// value is held to that, so a moved or shortened event does not block the other settings.
func freezeOutsideEvent(current, in eventConfigModel.ResultsSettings, start time.Time, finish *time.Time) string {
	if !in.FreezeEnabled {
		return ""
	}
	switching := !current.FreezeEnabled || in.FreezeStartMode.OrDefault() != current.FreezeStartMode.OrDefault()
	if in.FreezeStartMode.OrDefault() == eventConfigModel.FreezeStartAtTime {
		at := in.FreezeAt
		if at == nil {
			return "FreezeAt"
		}
		if !switching && current.FreezeAt != nil && at.Equal(*current.FreezeAt) {
			return ""
		}
		if at.Before(start) || (finish != nil && at.After(*finish)) {
			return "FreezeAt"
		}
		return ""
	}
	if finish == nil {
		if switching {
			return "FreezeStartMode"
		}
		return ""
	}
	if in.FreezeMinutes != current.FreezeMinutes && time.Duration(in.FreezeMinutes)*time.Minute > finish.Sub(start) {
		return "FreezeMinutes"
	}
	return ""
}

// SetResultsOpened ends the freeze ("open results") or restores it. It tells nobody: the organizers send the notice
// themselves (SendResultsNotice).
func (u *EventUseCase) SetResultsOpened(ctx context.Context, eventID uuid.UUID, opened bool, by uuid.UUID) (ResultsSettingsView, error) {
	now := time.Now()
	cfg, err := u.mutateEventConfigAs(ctx, eventID, eventJournalModel.ActionResultsOpened, func(c *eventConfigModel.EventConfig) error {
		c.SetResultsOpened(opened, now, by)
		return nil
	})
	if err != nil {
		return ResultsSettingsView{}, err
	}
	if err = u.announceScoreboardReload(ctx, eventID, now); err != nil {
		return ResultsSettingsView{}, err
	}
	return u.resultsSettingsView(ctx, cfg)
}

// participantsSeeResults: the event is running or finished and its results
// are not hidden, so participants read the board now.
func participantsSeeResults(visibility eventConfigModel.Visibility, lifecycle eventModel.Lifecycle, now time.Time) bool {
	if visibility == eventConfigModel.VisibilityHidden {
		return false
	}
	status := lifecycle.Status(now)
	return status == eventModel.LifecycleStarted || status == eventModel.LifecycleFinished
}

// announceScoreboardReloadIn is announceScoreboardReload inside a transaction the caller holds.
func (u *EventUseCase) announceScoreboardReloadIn(ctx context.Context, repo IRepository, eventID uuid.UUID, now time.Time) error {
	if _, err := eventResultRepo.New(repo).Advance(ctx, eventID, eventResultRepo.Change{Kind: eventResultRepo.ChangeScoreboardRecalculated, Payload: json.RawMessage(`{}`), CreatedAt: now.UTC()}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	return nil
}

func (u *EventUseCase) announceScoreboardReload(ctx context.Context, eventID uuid.UUID, now time.Time) error {
	if _, err := u.results.Advance(ctx, eventID, eventResultRepo.Change{Kind: eventResultRepo.ChangeScoreboardRecalculated, Payload: json.RawMessage(`{}`), CreatedAt: now.UTC()}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	return nil
}

func (u *EventUseCase) resultsSettingsView(ctx context.Context, cfg eventConfigModel.EventConfig) (ResultsSettingsView, error) {
	finish, err := u.eventFinish(ctx, cfg.EventID)
	if err != nil {
		return ResultsSettingsView{}, err
	}
	s := cfg.Results
	sentAt, recipients, err := u.resultsNotice(ctx, cfg.EventID)
	if err != nil {
		return ResultsSettingsView{}, err
	}
	return ResultsSettingsView{NoticeSentAt: sentAt, NoticeRecipients: recipients, UpdatedAt: cfg.UpdatedAt, ScoreboardVisibility: cfg.ScoreboardVisibility, FreezeEnabled: s.FreezeEnabled, FreezeStartMode: s.FreezeStartMode.OrDefault(), FreezeMinutes: s.FreezeMinutes, FreezeAt: s.FreezeAt, FreezeEndMode: s.FreezeEndMode.OrDefault(), LiveFreeze: s.LiveFreeze,
		FreezeBannerText: s.FreezeBannerText, FreezeBannerLevel: eventConfigModel.FreezeBannerLevelOrDefault(s.FreezeBannerLevel),
		OpenedAt: s.OpenedAt, Freeze: freezeView(s, finish, time.Now()),
		SolvesVisibility: s.SolvesVisibility.OrDefault(), ShowLastAnswer: s.TeamDetail.ShowsLastAnswer()}, nil
}

func (u *EventUseCase) eventFinish(ctx context.Context, eventID uuid.UUID) (*time.Time, error) {
	lifecycle, err := u.eventLifecycle(ctx, eventID)
	if err != nil {
		return nil, err
	}
	return lifecycle.EffectiveFinishAt(), nil
}

func (u *EventUseCase) eventLifecycle(ctx context.Context, eventID uuid.UUID) (eventModel.Lifecycle, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.Lifecycle{}, eventModel.ErrEventNotFound.Err()
		}
		return eventModel.Lifecycle{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return e.Lifecycle, nil
}

// GetManageResults is the moderators' own live table, independent of the
// public visibility and the freeze. Hidden and not admitted teams are listed
// with marks and without a rank; the moderators team is listed too, as a hidden
// team without a name.
func (u *EventUseCase) GetManageResults(ctx context.Context, eventID uuid.UUID) (ManageResultsView, error) {
	now := time.Now()
	cfg, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	lifecycle, err := u.eventLifecycle(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, err
	}
	finish := lifecycle.EffectiveFinishAt()
	revision, err := u.results.CurrentRevision(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event result revision").Err()
	}
	rows, err := u.scoreboard.ListManage(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event results").Err()
	}
	solves, err := u.scoreboard.ListManageSolves(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event solves").Err()
	}
	hints, err := u.scoreboard.HintTotals(ctx, eventID)
	if err != nil {
		return ManageResultsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count event hints").Err()
	}
	byTeam := make(map[uuid.UUID][]ManageResultsSolveView, len(rows))
	for _, solve := range solves {
		byTeam[solve.TeamID] = append(byTeam[solve.TeamID], ManageResultsSolveView{ChallengeID: solve.ChallengeID, ChallengeName: solve.ChallengeName,
			Points: solve.Points, SolvedAt: solve.SolvedAt, FirstBlood: solve.FirstBlood})
	}
	generatedAt := revision.UpdatedAt
	if generatedAt.IsZero() {
		generatedAt = now.UTC()
	}
	view := ManageResultsView{Revision: revision.Revision, GeneratedAt: generatedAt, Freeze: freezeView(cfg.Results, finish, now),
		ParticipantsSee: participantsSeeResults(cfg.ScoreboardVisibility, lifecycle, now), Teams: make([]ManageResultsTeamView, 0, len(rows))}
	var rank int32
	for _, row := range rows {
		team := ManageResultsTeamView{TeamID: row.TeamID, Name: row.PublicName, RealName: row.RealName, Individual: row.Individual, Hidden: row.Hidden, Admitted: row.Admitted, Moderators: row.Moderators,
			Points: row.Points, Solved: row.Solved, LastSolveAt: row.LastSolveAt,
			Hints: hints[row.TeamID].Hints, HintPoints: hints[row.TeamID].Charged, Solves: byTeam[row.TeamID]}
		if row.Moderators {
			team.Name, team.RealName = "", ""
		}
		if team.Solves == nil {
			team.Solves = []ManageResultsSolveView{}
		}
		if row.Pseudonym != "" {
			pseudonym := row.Pseudonym
			team.Pseudonym = &pseudonym
		}
		switch {
		case row.Hidden:
			view.Counts.Hidden++
		case !row.Admitted:
			view.Counts.NotAdmitted++
		default:
			rank++
			ranked := rank
			team.Rank = &ranked
			view.Counts.Ranked++
		}
		view.Teams = append(view.Teams, team)
	}
	return view, nil
}

// AnnulSolve rejects, in one transaction, every accepted attempt of one team
// on one challenge with the same reason. The solve disappears, scores are
// recomputed and live clients reload. Each rejection stays in the audit trail.
func (u *EventUseCase) AnnulSolve(ctx context.Context, eventID, teamID, challengeID uuid.UUID, reason string, by uuid.UUID) (AnnulSolveView, error) {
	if u.uow == nil {
		return AnnulSolveView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return AnnulSolveView{}, err
	}
	defer unit.Restore()
	view, err := u.annulSolveIn(txCtx, txRepo, eventID, teamID, challengeID, reason, by, now)
	if err != nil {
		return AnnulSolveView{}, err
	}
	if err = unit.Save(); err != nil {
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to annul solve").Err()
	}
	return view, nil
}

// annulSolveIn is AnnulSolve inside a unit of work the caller owns and saves: a decision of a case annuls the solve and
// records the decision together.
func (u *EventUseCase) annulSolveIn(txCtx context.Context, txRepo IRepository, eventID, teamID, challengeID uuid.UUID, reason string, by uuid.UUID, now time.Time) (AnnulSolveView, error) {
	var err error
	// The team must be this event's before any row is locked: a team of another event gets the same answer as a
	// team without a solve, and its admission and lab rows are never held by this event's managers. The check is a
	// plain read, so the lock order (lab, then team challenge) stays as everywhere else.
	if _, err = eventTeamRepo.New(txRepo).GetByID(txCtx, eventID, teamID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return AnnulSolveView{}, challengeAttemptModel.ErrNothingToAnnul.Err()
		}
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team").Err()
	}
	if _, err = lockChallengeLabInTransaction(txCtx, txRepo, teamID, challengeID); err != nil {
		return AnnulSolveView{}, err
	}
	attempts := challengeAttemptRepo.New(txRepo)
	// A missing team challenge has nothing accepted either.
	var accepted []uuid.UUID
	teamChallengeID, err := attempts.LockTeamChallenge(txCtx, eventID, teamID, challengeID)
	switch {
	case err == nil:
		if accepted, err = attempts.EffectiveCorrectAttempts(txCtx, teamChallengeID); err != nil {
			return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list accepted attempts").Err()
		}
	case !repositoryTools.IsObjectNotFoundError(err):
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock team challenge").Err()
	}
	if len(accepted) == 0 {
		return AnnulSolveView{}, challengeAttemptModel.ErrNothingToAnnul.Err()
	}
	for _, attemptID := range accepted {
		decision, decisionErr := challengeAttemptModel.NewManualDecision(attemptID, challengeAttemptModel.DecisionRejected, reason, by, now)
		if decisionErr != nil {
			return AnnulSolveView{}, decisionErr
		}
		if err = attempts.RecordDecision(txCtx, decision); err != nil {
			return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record challenge attempt decision").Err()
		}
	}
	effective, err := attempts.EffectiveSolvedAt(txCtx, teamChallengeID)
	if err != nil {
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to calculate challenge result").Err()
	}
	if _, _, err = attempts.RefreshSolvedProjectionValue(txCtx, teamChallengeID, effective); err != nil {
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to recalculate challenge result").Err()
	}
	// Removing a solve can move dynamic points of other solves: reload all.
	if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
		return AnnulSolveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	// An annulled solve relocks the labs that need it as prerequisite.
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, now); err != nil {
		return AnnulSolveView{}, err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionSolveAnnulled,
		ObjectType: eventJournalModel.ObjectTeam, ObjectID: teamID, Reason: reason,
		Before: eventJournalModel.Facts{"solved": true}, After: eventJournalModel.Facts{"solved": false, "challenge_id": challengeID,
			"attempts_rejected": len(accepted)}}); err != nil {
		return AnnulSolveView{}, err
	}
	return AnnulSolveView{TeamID: teamID, ChallengeID: challengeID, Rejected: len(accepted), AttemptIDs: accepted}, nil
}

// GetSolutionAttemptsStamp is the change marker of the live attempts journal.
func (u *EventUseCase) GetSolutionAttemptsStamp(ctx context.Context, eventID uuid.UUID) (SolutionAttemptsStampView, error) {
	stamp, err := u.attempts.Stamp(ctx, eventID)
	if err != nil {
		return SolutionAttemptsStampView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read attempts journal state").Err()
	}
	return SolutionAttemptsStampView{Attempts: stamp.Attempts, Decisions: stamp.Decisions, HintUnlocks: stamp.HintUnlocks}, nil
}
