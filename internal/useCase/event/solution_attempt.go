package event

import (
	"context"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	challengeAttemptRepo "github.com/cybericebox/backend/internal/delivery/repository/challengeAttemptRepo"
	teamChallengeRepo "github.com/cybericebox/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/backend/internal/model"
	challengeAttemptModel "github.com/cybericebox/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	"github.com/cybericebox/backend/pkg/pagination"
)

func (u *EventUseCase) ListSolutionAttempts(ctx context.Context, f ListSolutionAttemptsFilter) (SolutionAttemptsListResult, error) {
	limit := f.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	if f.SortBy != "" {
		return u.listSortedSolutionAttempts(ctx, f, limit)
	}
	cursorAt, cursorID := cursorSentinelTime, maxUUID
	if f.Cursor != uuid.Nil {
		at, id, err := u.attempts.Cursor(ctx, f.EventID, f.Cursor)
		if err != nil {
			// An unknown cursor must not silently restart at page 1: the
			// client would show duplicates as if it were the next page.
			if repositoryTools.IsObjectNotFoundError(err) {
				return SolutionAttemptsListResult{}, challengeAttemptModel.ErrAttemptCursorInvalid.Err()
			}
			return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to resolve solution attempt cursor").Err()
		}
		cursorAt, cursorID = at, id
	}
	filter := challengeAttemptRepo.ListFilter{EventID: f.EventID, TeamID: f.TeamID, ParticipantID: f.ParticipantID, ChallengeID: f.ChallengeID, Correct: f.Correct, ReviewPending: f.ReviewPending, FromAt: f.FromAt, ToAt: f.ToAt, CursorReceivedAt: cursorAt, CursorID: cursorID, Limit: int32(limit + 1)}
	rows, err := u.attempts.List(ctx, filter)
	if err != nil {
		return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list solution attempts").Err()
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	items := make([]SolutionAttemptView, 0, len(rows))
	for _, row := range rows {
		items = append(items, solutionAttemptView(row))
	}
	total, err := u.attempts.Count(ctx, filter)
	if err != nil {
		return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count solution attempts").Err()
	}
	result := SolutionAttemptsListResult{Items: items, HasMore: hasMore, Total: total}
	if hasMore {
		result.NextCursor = items[len(items)-1].ID
	}
	return result, nil
}

// listSortedSolutionAttempts answers a page of the log sorted by a chosen column (the handler accepts only the listed
// ones): the database picks the ids of the
// page after the (key, id) of the cursor, then their rows are read and put in that order.
func (u *EventUseCase) listSortedSolutionAttempts(ctx context.Context, f ListSolutionAttemptsFilter, limit int) (SolutionAttemptsListResult, error) {
	after, err := pagination.DecodeSortCursor(f.SortCursor, f.SortBy, f.SortDesc)
	if err != nil {
		return SolutionAttemptsListResult{}, challengeAttemptModel.ErrAttemptCursorInvalid.Err()
	}
	filter := challengeAttemptRepo.ListFilter{EventID: f.EventID, TeamID: f.TeamID, ParticipantID: f.ParticipantID, ChallengeID: f.ChallengeID, Correct: f.Correct, ReviewPending: f.ReviewPending, FromAt: f.FromAt, ToAt: f.ToAt}
	keys, err := u.attempts.SortKeys(ctx, filter, f.SortBy, f.SortDesc, after, int32(limit+1)) //nolint:gosec // bounded page size
	if err != nil {
		return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to sort solution attempts").Err()
	}
	result := SolutionAttemptsListResult{Items: []SolutionAttemptView{}}
	if len(keys) > limit {
		keys = keys[:limit]
		last := keys[len(keys)-1]
		result.HasMore = true
		result.NextSortCursor = pagination.SortCursor{By: f.SortBy, Desc: f.SortDesc, Key: last.Key, ID: last.ID}.Encode()
	}
	if result.Total, err = u.attempts.Count(ctx, filter); err != nil {
		return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count solution attempts").Err()
	}
	if len(keys) == 0 {
		return result, nil
	}
	for _, key := range keys {
		filter.IDs = append(filter.IDs, key.ID)
	}
	filter.CursorReceivedAt, filter.CursorID, filter.Limit = cursorSentinelTime, maxUUID, int32(len(keys)) //nolint:gosec // bounded page size
	rows, err := u.attempts.List(ctx, filter)
	if err != nil {
		return SolutionAttemptsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list solution attempts").Err()
	}
	byID := make(map[uuid.UUID]challengeAttemptRepo.SolutionAttempt, len(rows))
	for _, row := range rows {
		byID[row.ID] = row
	}
	for _, key := range keys {
		if row, ok := byID[key.ID]; ok {
			result.Items = append(result.Items, solutionAttemptView(row))
		}
	}
	return result, nil
}

func solutionAttemptView(row challengeAttemptRepo.SolutionAttempt) SolutionAttemptView {
	// A choice is stored by item ids; the organizers read the words, and what is right where no value is pinned.
	answer := eventChallengeModel.AnswerOfSnapshot(row.Snapshot)
	row.Answer = answer.Describe(row.Answer)
	if key := answer.DescribeKey(row.AnswerKey); key != "" {
		row.ExpectedFlag = key
	}
	return SolutionAttemptView{ID: row.ID, EventTeamID: row.EventTeamID, TeamName: row.TeamName, TeamChallengeID: row.TeamChallengeID, EventChallengeID: row.EventChallengeID, ChallengeName: row.ChallengeName, EventExerciseID: row.EventExerciseID, UserID: row.UserID, ParticipantName: row.ParticipantName, Answer: row.Answer, ExpectedFlag: row.ExpectedFlag, AutomaticCorrect: row.AutomaticCorrect, Decision: row.Decision, DecisionReason: row.DecisionReason, DecidedBy: row.DecidedBy, DecidedAt: row.DecidedAt, DecisionID: row.DecisionID, Correct: row.Correct, ReceivedAt: row.ReceivedAt, Points: row.Points, AttemptsAllowed: row.AttemptsAllowed, AttemptsUsed: row.AttemptsUsed, Reviewed: row.Reviewed, ReviewPending: row.ReviewPending, QuestionText: row.QuestionText, BigTaskName: row.BigTaskName}
}

// DecideSolutionAttempt appends an auditable moderator verdict without
// modifying the submitted answer. Refreshing the rebuildable solved-task
// projection in the same transaction keeps fast result reads aligned with the
// latest effective verdict while preserving the attempt's original received_at.
func (u *EventUseCase) DecideSolutionAttempt(ctx context.Context, eventID, attemptID uuid.UUID, in DecideSolutionAttemptInput) (SolutionAttemptDecisionView, error) {
	if u.uow == nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	decision, err := challengeAttemptModel.NewManualDecision(attemptID, in.Decision, in.Reason, in.DecidedBy, time.Now())
	if err != nil {
		return SolutionAttemptDecisionView{}, err
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return SolutionAttemptDecisionView{}, err
	}
	defer unit.Restore()
	identity, err := challengeAttemptRepo.New(txRepo).Identity(txCtx, eventID, attemptID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return SolutionAttemptDecisionView{}, challengeAttemptModel.ErrAttemptNotFound.Err()
		}
		return SolutionAttemptDecisionView{}, err
	}
	if _, err = lockChallengeLabInTransaction(txCtx, txRepo, identity.TeamID, identity.ChallengeID); err != nil {
		return SolutionAttemptDecisionView{}, err
	}
	attempts := challengeAttemptRepo.New(txRepo)
	target, err := attempts.GetForDecision(txCtx, eventID, attemptID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return SolutionAttemptDecisionView{}, challengeAttemptModel.ErrAttemptNotFound.Err()
		}
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get challenge attempt").Err()
	}
	// The attempt is locked: what stands now is what this verdict would overwrite. Somebody else got there first when it
	// is not the one the person looked at.
	current, err := attempts.GetCurrentDecision(txCtx, attemptID)
	if err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the current verdict").Err()
	}
	seen, checked := uuid.Nil, current.Reviewed
	if in.SeenDecisionID != nil {
		seen, checked = *in.SeenDecisionID, true
	}
	if checked && current.ID != seen {
		refused := challengeAttemptModel.ErrAttemptAlreadyDecided
		if current.ID != uuid.Nil {
			named := refused.WithPublicContext("decided_by", current.DecidedBy).WithPublicContext("decided_at", current.DecidedAt)
			// The person who got there first is named for the one who decides now: both manage the answers.
			if decider, nameErr := userRepo.New(txRepo).GetByID(txCtx, current.DecidedBy); nameErr == nil {
				named = named.WithPublicContext("decided_by_name", strings.TrimSpace(decider.FirstName+" "+decider.LastName))
			}
			return SolutionAttemptDecisionView{}, named.Err()
		}
		return SolutionAttemptDecisionView{}, refused.Err()
	}
	beforeChallenge, err := teamChallengeRepo.New(txRepo).Get(txCtx, target.EventTeamID, target.EventChallengeID)
	if err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get current challenge result").Err()
	}
	if err = attempts.RecordDecision(txCtx, decision); err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record challenge attempt decision").Err()
	}
	effective, err := attempts.EffectiveSolvedAt(txCtx, target.TeamChallengeID)
	if err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to calculate challenge result").Err()
	}
	var award *int32
	if effective.Solved && beforeChallenge.SolvedAt == nil {
		award, err = fixedAward(txCtx, attempts, target.TeamChallengeID, effective.SolvedAt)
		if err != nil {
			return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to calculate challenge award").Err()
		}
	}
	afterAt, afterSolved, err := attempts.RefreshSolvedProjectionValue(txCtx, target.TeamChallengeID, effective, award)
	if err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to recalculate challenge result").Err()
	}
	var after *time.Time
	if afterSolved {
		after = &afterAt
	}
	if award == nil && afterSolved && beforeChallenge.SolvedAt == nil {
		err = recordScoreboardRecalculation(txCtx, txRepo, eventID)
	} else {
		err = recordResultChange(txCtx, txRepo, eventID, target.EventTeamID, target.EventChallengeID, beforeChallenge.SolvedAt, after)
	}
	if err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	if afterSolved != (beforeChallenge.SolvedAt != nil) {
		if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, target.EventTeamID, time.Now()); err != nil {
			return SolutionAttemptDecisionView{}, err
		}
	}
	if _, err = completeLabInTransaction(txCtx, txRepo, target.EventTeamID, target.EventChallengeID, decision.DecidedAt); err != nil {
		return SolutionAttemptDecisionView{}, err
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: in.DecidedBy, Action: eventJournalModel.ActionAttemptDecided,
		ObjectType: eventJournalModel.ObjectAttempt, ObjectID: attemptID, Reason: shownReason(decision.Reason),
		Before: eventJournalModel.Facts{"solved": beforeChallenge.SolvedAt != nil},
		After: eventJournalModel.Facts{"decision": decision.Decision.String(), "solved": afterSolved,
			"team_id": target.EventTeamID, "challenge_id": target.EventChallengeID}}); err != nil {
		return SolutionAttemptDecisionView{}, err
	}
	if err = unit.Save(); err != nil {
		return SolutionAttemptDecisionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to decide challenge attempt").Err()
	}
	u.wakeLabLifecycle(ctx)
	return SolutionAttemptDecisionView{AttemptID: attemptID, DecisionID: decision.ID, Decision: decision.Decision, Reason: shownReason(decision.Reason), DecidedBy: decision.DecidedBy, DecidedAt: decision.DecidedAt, Correct: decision.Decision.EffectiveCorrect(target.AutomaticCorrect)}, nil
}

// shownReason is the reason of a verdict as it is told: an accepted answer given without one has none.
func shownReason(reason string) string {
	if reason == challengeAttemptModel.NoReason {
		return ""
	}
	return reason
}
