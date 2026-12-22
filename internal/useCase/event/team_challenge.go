package event

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventCorrectionRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventLabRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/requestIdempotencyRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	challengeAttempt "github.com/cybericebox/backend/internal/model/challengeAttempt"
	"github.com/cybericebox/backend/internal/model/clientip"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	eventExerciseModel "github.com/cybericebox/backend/internal/model/eventExercise"
	eventTeamModel "github.com/cybericebox/backend/internal/model/eventTeam"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	teamChallengeModel "github.com/cybericebox/backend/internal/model/teamChallenge"
)

const challengeSubmissionIdempotencyScope = "event.challenge.submit"

type storedChallengeSubmissionResult struct {
	Lab        *ParticipantLabView `json:"lab"`
	Correct    bool                `json:"correct"`
	FirstSolve bool                `json:"firstSolve"`
	Pending    bool                `json:"pending,omitempty"`
}

// SubmitChallenge checks an answer; a refused submission (rate limit,
// closed runtime, locked task, ...) is logged for analytics.
func (u *EventUseCase) SubmitChallenge(ctx context.Context, eventID, userID, challengeID uuid.UUID, in SubmitChallengeInput) (SubmitChallengeResult, error) {
	result, err := u.submitChallenge(ctx, eventID, userID, challengeID, in, false)
	if err != nil {
		u.recordRejectedSubmission(ctx, eventID, userID, challengeID, in.ReceivedAt, err)
	}
	return result, err
}

// SubmitModeratorsChallenge submits an answer as the event's moderators team.
// It is a normal submission of a normal (hidden) team: the attempt, solve,
// points and hints are recorded like any team's. The moderators may test
// tasks before the start and outside the competition window, but not once
// the event is withdrawn or archived. The board they see is not gated by
// prerequisites or publication.
func (u *EventUseCase) SubmitModeratorsChallenge(ctx context.Context, eventID, userID, challengeID uuid.UUID, in SubmitChallengeInput) (SubmitChallengeResult, error) {
	return u.submitChallenge(ctx, eventID, userID, challengeID, in, true)
}

// moderatorsSubmitTeam returns the moderators team for a submission and checks
// that the event still runs: the moderators may answer before the start and
// outside the window, but not after it is withdrawn.
func (u *EventUseCase) moderatorsSubmitTeam(ctx context.Context, txRepo IRepository, eventID uuid.UUID, at time.Time) (uuid.UUID, error) {
	event, err := eventRepo.New(txRepo).GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, eventModel.ErrEventNotFound.Err()
		}
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event lifecycle").Err()
	}
	if event.Lifecycle.Status(at) == eventModel.LifecycleWithdrawn || event.Status(at) == eventModel.EventArchivedStatus {
		return uuid.Nil, eventModel.ErrEventRuntimeNotOpen.Err()
	}
	return u.resolveModeratorsTeamInTransaction(ctx, txRepo, event)
}

func (u *EventUseCase) submitChallenge(ctx context.Context, eventID, userID, challengeID uuid.UUID, in SubmitChallengeInput, moderators bool) (SubmitChallengeResult, error) {
	if u.uow == nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	if in.IdempotencyKey == uuid.Nil {
		return SubmitChallengeResult{}, challengeAttempt.ErrIdempotencyKeyRequired.Err()
	}
	canonicalAnswer := strings.TrimSpace(in.Answer)
	// A refusal before anything is read: nothing longer than the longest answer is looked at. The limit of the kind of the
	// question (a flag is short, a text is longer) is held below, where the question is known.
	if err := challengeAttempt.CheckAnswerLength(canonicalAnswer, true); err != nil {
		return SubmitChallengeResult{}, err
	}
	if in.Choice.TooLong() {
		return SubmitChallengeResult{}, challengeAttempt.ErrAnswerInvalid.Err()
	}
	requestHash := sha256.Sum256([]byte(eventID.String() + "\x00" + challengeID.String() + "\x00" + canonicalAnswer + in.Choice.Identity()))
	now := time.Now()
	// A finish by hand that is being made is waited for, and this answer is judged against it.
	txCtx, txRepo, unit, err := u.answerUnit(ctx, eventID)
	if err != nil {
		return SubmitChallengeResult{}, err
	}
	defer unit.Restore()
	// The question first, shared with the other answers: a withdrawal or an accepted answer that is being made is waited for,
	// and the lab and team rows below are taken after it, in the order a correction takes them.
	if err = eventCorrectionRepo.New(txRepo).LockShared(txCtx, challengeID); err != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the question").Err()
	}
	idempotency := requestIdempotencyRepo.New(txRepo)
	record, created, err := idempotency.Reserve(txCtx, requestIdempotencyRepo.Key{OwnerID: userID, Scope: challengeSubmissionIdempotencyScope, IdempotencyKey: in.IdempotencyKey}, requestHash[:], now, now.Add(24*time.Hour))
	if err != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to reserve idempotency key").Err()
	}
	if !created {
		if !bytes.Equal(record.RequestHash, requestHash[:]) {
			return SubmitChallengeResult{}, challengeAttempt.ErrIdempotencyKeyConflict.Err()
		}
		if !record.Completed {
			return SubmitChallengeResult{}, challengeAttempt.ErrIdempotencyInProgress.Err()
		}
		var stored storedChallengeSubmissionResult
		if err = json.Unmarshal(record.ResponseBody, &stored); err != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read idempotent response").Err()
		}
		if stored.Lab != nil {
			lab, getErr := eventLabRepo.New(txRepo).Get(txCtx, stored.Lab.ID)
			if getErr != nil {
				return SubmitChallengeResult{}, getErr
			}
			view := participantLabView(lab)
			stored.Lab = &view
		}
		return SubmitChallengeResult{Correct: stored.Correct, FirstSolve: stored.FirstSolve, Pending: stored.Pending, Lab: stored.Lab}, nil
	}
	var teamID uuid.UUID
	var submitAccess teamAccess
	if moderators {
		if teamID, err = u.moderatorsSubmitTeam(txCtx, txRepo, eventID, in.ReceivedAt); err != nil {
			return SubmitChallengeResult{}, err
		}
	} else {
		var accessErr error
		if submitAccess, accessErr = u.loadTeamAccess(txCtx, accessReposOn(txRepo), eventID, userID, in.ReceivedAt, participantModel.ErrParticipantAccessForbidden.Err()); accessErr != nil {
			return SubmitChallengeResult{}, accessErr
		}
		teamID = submitAccess.TeamID
		// One rule for every path, judged at the request time: a submission received before a part closes is rated
		// even when it is processed after, and one received after the event finished is refused before any lock.
		// ReceivedAt is stamped when the request arrived on this process while the board shows the part by the clock of the
		// database: the two hosts keep time by NTP, so a part opens for the answer and for the display within a second of
		// each other (not enforced here).
		decision, _, decideErr := submitAccess.task(txCtx, challengeID)
		if decideErr != nil {
			return SubmitChallengeResult{}, decideErr
		}
		if refuseErr := refusal(decision, actionSubmit); refuseErr != nil {
			return SubmitChallengeResult{}, refuseErr
		}
	}
	if _, err = lockChallengeLabInTransaction(txCtx, txRepo, teamID, challengeID); err != nil {
		return SubmitChallengeResult{}, err
	}
	// The row of the team is locked now, so a decision of the jury is either committed (and read here) or waits for this answer:
	// the answer and the decision happen one after the other, and an answer taken after a decision does not count.
	if !moderators {
		before := submitAccess.Standing
		if standingErr := submitAccess.refreshStanding(txCtx); standingErr != nil {
			return SubmitChallengeResult{}, standingErr
		}
		if submitAccess.Standing != before {
			decision, _, decideErr := submitAccess.task(txCtx, challengeID)
			if decideErr != nil {
				return SubmitChallengeResult{}, decideErr
			}
			if refuseErr := refusal(decision, actionSubmit); refuseErr != nil {
				return SubmitChallengeResult{}, refuseErr
			}
		}
	}
	tc, err := teamChallengeRepo.New(txRepo).Get(txCtx, teamID, challengeID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return SubmitChallengeResult{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team challenge").Err()
	}
	if moderators {
		if tc.EventID != eventID || !onModeratorsBoard(tc.Readiness) {
			return SubmitChallengeResult{}, teamChallengeModel.ErrTeamChallengeTransition.Err()
		}
	}
	answerKind := eventChallengeModel.AnswerOfSnapshot(tc.Snapshot)
	// A theory task is only read.
	if eventChallengeModel.IsTheorySnapshot(tc.Snapshot) {
		return SubmitChallengeResult{}, challengeAttempt.ErrAnswerInvalid.Err()
	}
	choosing := eventChallengeModel.IsChoice(answerKind.Type)
	switch {
	case choosing:
		if canonicalAnswer != "" {
			return SubmitChallengeResult{}, challengeAttempt.ErrAnswerInvalid.Err()
		}
		if canonicalAnswer, err = answerKind.CanonicalChoice(in.Choice); err != nil {
			return SubmitChallengeResult{}, err
		}
		in.Answer = canonicalAnswer
	case !in.Choice.Empty():
		return SubmitChallengeResult{}, challengeAttempt.ErrAnswerInvalid.Err()
	default:
		if err = challengeAttempt.CheckAnswerLength(canonicalAnswer, answerKind.Type == exerciseModel.AnswerTypeText); err != nil {
			return SubmitChallengeResult{}, err
		}
	}
	// A reviewed question has no wrong answers to count: a person decides, so the attempt limit does not apply.
	if err = throttleSubmission(txCtx, challengeAttemptRepo.New(txRepo), eventID, teamID, tc.EventChallengeID, tc.ID, in.ReceivedAt, !moderators && !answerKind.Reviewed); err != nil {
		return SubmitChallengeResult{}, err
	}
	// A new answer to a reviewed question replaces the one still waiting for a person (a wrong upload is mended by
	// sending the right one): both stay in the history, only the newest waits for a verdict.
	correct, credit, err := answerKind.Judge(tc.AnswerKey, tc.ExpectedFlag, canonicalAnswer, in.Answer)
	if err != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to judge the answer").Err()
	}
	// An answer the organizers accepted afterwards counts like the expected one: it is stored as sent and a verdict that
	// points at the correction accepts it, so undoing the correction takes it back.
	var acceptedBy *eventCorrectionRepo.StandingAnswer
	if !correct && !answerKind.Reviewed {
		accepted, acceptedErr := eventCorrectionRepo.New(txRepo).StandingAnswers(txCtx, tc.EventChallengeID)
		if acceptedErr != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(acceptedErr).WithMessage("Failed to read the accepted answers").Err()
		}
		for i := range accepted {
			matches := false
			if choosing {
				set, ok := eventChallengeModel.ParseAcceptedChoice(accepted[i].Value)
				matches = ok && set.Accepts(tc.VariantIndex, canonicalAnswer)
			} else {
				matches = answerKind.Matches(accepted[i].Value, canonicalAnswer, in.Answer)
			}
			if matches {
				acceptedBy, correct = &accepted[i], true
				break
			}
		}
	}
	pending := answerKind.Reviewed && !correct
	var before *time.Time
	wasSolved := false
	if correct {
		beforeAt, solved, refreshErr := challengeAttemptRepo.New(txRepo).RefreshSolvedProjection(txCtx, tc.ID, nil)
		if refreshErr != nil {
			err = refreshErr
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to refresh challenge result").Err()
		}
		wasSolved = solved
		if solved {
			before = &beforeAt
		}
	}
	a, err := challengeAttempt.New(eventID, teamID, tc.ID, userID, in.Answer, correct && acceptedBy == nil, in.ReceivedAt)
	if err != nil {
		return SubmitChallengeResult{}, err
	}
	a.Reviewed = answerKind.Reviewed
	if acceptedBy == nil {
		a.Credit = credit
	}
	a.IP = clientip.Public(in.ClientIP)
	if _, err = challengeAttemptRepo.New(txRepo).Create(txCtx, a); err != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create challenge attempt").Err()
	}
	if acceptedBy != nil {
		verdict, verdictErr := challengeAttempt.NewManualDecision(a.ID, challengeAttempt.DecisionAccepted, "Accepted by a correction of the question", acceptedBy.By, in.ReceivedAt)
		if verdictErr != nil {
			return SubmitChallengeResult{}, verdictErr
		}
		if err = challengeAttemptRepo.New(txRepo).RecordCorrectionDecision(txCtx, verdict, acceptedBy.CorrectionID); err != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record challenge attempt decision").Err()
		}
	}
	// A partly right choice or matching may improve what the team holds; whether it counts is the event's setting, read
	// by the scoring. Live results load again, as other teams' rows stay.
	if !correct && credit > 0 {
		if _, err = challengeAttemptRepo.New(txRepo).RefreshPartials(txCtx, tc.ID); err != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record the partial credit").Err()
		}
		visible, visibleErr := eventTeamRepo.New(txRepo).Visible(txCtx, eventID, teamID)
		if visibleErr != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(visibleErr).WithMessage("Failed to read team visibility").Err()
		}
		if visible {
			if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
				return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
			}
		}
	}
	first := false
	if correct {
		attempts := challengeAttemptRepo.New(txRepo)
		effective, refreshErr := attempts.EffectiveSolvedAt(txCtx, tc.ID)
		if refreshErr != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(refreshErr).WithMessage("Failed to calculate challenge result").Err()
		}
		var award *int32
		if effective.Solved && !wasSolved {
			award, refreshErr = fixedAward(txCtx, attempts, tc.ID, effective.SolvedAt)
			if refreshErr != nil {
				return SubmitChallengeResult{}, model.ErrPlatform.WithError(refreshErr).WithMessage("Failed to calculate challenge award").Err()
			}
		}
		afterAt, afterSolved, refreshErr := attempts.RefreshSolvedProjectionValue(txCtx, tc.ID, effective, award)
		if refreshErr != nil {
			err = refreshErr
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to refresh challenge result").Err()
		}
		var after *time.Time
		if afterSolved {
			after = &afterAt
		}
		// A hidden team is absent from the public results, so its solve is
		// not announced to the live clients; unhiding it advances the revision.
		visible, visibleErr := eventTeamRepo.New(txRepo).Visible(txCtx, eventID, teamID)
		if visibleErr != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(visibleErr).WithMessage("Failed to read team visibility").Err()
		}
		switch {
		case !visible:
		case award == nil && afterSolved && !wasSolved:
			err = recordScoreboardRecalculation(txCtx, txRepo, eventID)
		default:
			err = recordResultChange(txCtx, txRepo, eventID, teamID, tc.EventChallengeID, before, after)
		}
		if err != nil {
			return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
		first = !wasSolved
		// A first solve may unlock the lab of a task that has it as prerequisite.
		if afterSolved && !wasSolved {
			if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, now); err != nil {
				return SubmitChallengeResult{}, err
			}
		}
	}
	labView, err := completeLabInTransaction(txCtx, txRepo, teamID, challengeID, now)
	if err != nil {
		return SubmitChallengeResult{}, err
	}
	body, marshalErr := json.Marshal(storedChallengeSubmissionResult{Correct: correct, FirstSolve: first, Pending: pending, Lab: labView})
	if marshalErr != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(marshalErr).WithMessage("Failed to encode idempotent response").Err()
	}
	completed, completeErr := idempotency.Complete(txCtx, record, 200, body)
	if completeErr != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(completeErr).WithMessage("Failed to complete idempotency key").Err()
	}
	if !completed {
		return SubmitChallengeResult{}, model.ErrPlatform.WithMessage("Idempotency key was not reserved").Err()
	}
	if err = unit.Save(); err != nil {
		return SubmitChallengeResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to submit challenge").Err()
	}
	u.wakeLabLifecycle(ctx)
	return SubmitChallengeResult{Correct: correct, FirstSolve: first, Pending: pending, Lab: labView}, nil
}

// throttleSubmission enforces the flag rate limits on the attempts already
// stored. Locking the team challenge serializes concurrent submissions of one
// challenge, so a burst cannot pass the count before any of it is recorded;
// the earlier team admission lock also serializes the team-wide count.
// With enforceAttemptLimit the task's flag attempt limit is checked first, on the locked row, so parallel wrong
// answers cannot pass it together; a submission refused by the rate limit is not stored and so never counts.
// Moderators testing on their board are not limited.
func throttleSubmission(ctx context.Context, attempts *challengeAttemptRepo.Repository, eventID, teamID, challengeID, teamChallengeID uuid.UUID, now time.Time, enforceAttemptLimit bool) error {
	if _, err := attempts.LockTeamChallenge(ctx, eventID, teamID, challengeID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock team challenge").Err()
	}
	if enforceAttemptLimit {
		state, err := attempts.AttemptLimit(ctx, teamChallengeID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to count wrong challenge attempts").Err()
		}
		if !state.Solved {
			if err = challengeAttempt.CheckAttemptsLeft(state.Max, state.Wrong); err != nil {
				return err
			}
		}
	}
	window, err := attempts.ChallengeWindow(ctx, teamChallengeID, challengeAttempt.ChallengeRateLimit, now)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to count challenge attempts").Err()
	}
	if err = challengeAttempt.ChallengeRateLimit.Check(window.Attempts, window.Oldest, now); err != nil {
		return err
	}
	window, err = attempts.TeamWindow(ctx, eventID, teamID, challengeAttempt.TeamRateLimit, now)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to count team attempts").Err()
	}
	return challengeAttempt.TeamRateLimit.Check(window.Attempts, window.Oldest, now)
}

// requireTeamAdmitted enforces the minimum team size: a team that is not
// admitted keeps its results but gets no challenges, files, labs or VPN.
func requireTeamAdmitted(ctx context.Context, teams *eventTeamRepo.Repository, eventID, teamID uuid.UUID) error {
	admitted, err := teams.Admitted(ctx, eventID, teamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get team admission").Err()
	}
	if !admitted {
		return eventTeamModel.ErrEventTeamNotAdmitted.Err()
	}
	return nil
}

// requireTeamFormed keeps tasks, labs and VPN from a team whose captain has not
// confirmed the roster yet (event_team_formed).
func requireTeamFormed(ctx context.Context, teams *eventTeamRepo.Repository, eventID, teamID uuid.UUID) error {
	formed, err := teams.Formed(ctx, eventID, teamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get team formation").Err()
	}
	if !formed {
		return eventTeamModel.ErrEventTeamNotFormed.Err()
	}
	return nil
}

// pickTeamVariant chooses a team's variant of an event exercise. Fixed mode
// gives every team the pinned variant. Per team, a team keeps the variant it
// already has (a challenge added later joins the same variant); a new team
// gets the least used variant, ties to the lowest index. The pick is
// serialized per event exercise and counted inside the caller's transaction,
// so two concurrent preparations never take the same free slot.
func pickTeamVariant(ctx context.Context, teamChallenges *teamChallengeRepo.Repository, teamID uuid.UUID, attachment eventExerciseModel.EventExercise, version exerciseModel.ExerciseVersion, flags *teamFlags) (int32, error) {
	if len(version.Variants) == 0 {
		return 0, model.ErrPlatform.WithMessage("Pinned exercise version has no variants").Err()
	}
	if attachment.VariantMode == eventExerciseModel.VariantModeFixed {
		if attachment.FixedVariantIndex == nil || *attachment.FixedVariantIndex >= int32(len(version.Variants)) {
			return 0, model.ErrPlatform.WithMessage("Pinned fixed variant is unavailable").Err()
		}
		return *attachment.FixedVariantIndex, nil
	}
	index, found, err := teamChallenges.TeamVariant(ctx, teamID, attachment.ID, len(version.Variants))
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to get the team variant").Err()
	}
	if found && index >= 0 && int(index) < len(version.Variants) {
		return index, nil
	}
	balance, err := lockedVariantBalance(ctx, teamChallenges, attachment.ID, len(version.Variants), variantWeights(version.Variants)...)
	if err != nil {
		return 0, err
	}
	index = balance.Pick()
	flags.heldLock()
	return index, nil
}

// variantWeights is the effective weight of each variant, in order.
func variantWeights(variants []exerciseModel.Variant) []int {
	weights := make([]int, len(variants))
	for i, variant := range variants {
		weights[i] = variant.EffectiveWeight()
	}
	return weights
}

// lockedVariantBalance takes the per-exercise pick lock (held until the
// transaction ends) and then counts the teams on each variant.
func lockedVariantBalance(ctx context.Context, teamChallenges *teamChallengeRepo.Repository, eventExerciseID uuid.UUID, variantCount int, weights ...int) (*teamChallengeModel.VariantBalance, error) {
	if err := teamChallenges.LockVariantPick(ctx, eventExerciseID); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the variant pick").Err()
	}
	return variantBalance(ctx, teamChallenges, eventExerciseID, variantCount, weights...)
}

// variantBalance counts the teams on each variant; the caller holds the
// variant pick lock.
func variantBalance(ctx context.Context, teamChallenges *teamChallengeRepo.Repository, eventExerciseID uuid.UUID, variantCount int, weights ...int) (*teamChallengeModel.VariantBalance, error) {
	used, err := teamChallenges.VariantUse(ctx, eventExerciseID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to count the variant use").Err()
	}
	return teamChallengeModel.NewVariantBalance(variantCount, used, weights...)
}
