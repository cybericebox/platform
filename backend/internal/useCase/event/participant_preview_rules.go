package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	preview "github.com/cybericebox/platform/backend/internal/model/participantPreview"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// The demonstration answers as the event would answer a team: the value of a task, the price of its hints, the limit of
// wrong answers and what the settings show are those of the event. A module the event has not connected has the plain
// values: 100 points, free hints, the event's limit.

// demoTaskPoints is the value of a task of a module the event has not connected.
const demoTaskPoints = 100

type previewRules struct {
	config eventConfigModel.EventConfig
	// tasks are the event's settings of the tasks of the connected module, by the task of the module.
	tasks map[uuid.UUID]eventChallengeModel.EventChallenge
}

// previewRulesOf reads the rules of the demonstration for one module.
func (u *EventUseCase) previewRulesOf(ctx context.Context, event uuid.UUID, entry exerciseModel.Exercise) (previewRules, error) {
	rules := previewRules{tasks: map[uuid.UUID]eventChallengeModel.EventChallenge{}}
	config, err := u.configs.Get(ctx, event)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return rules, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	rules.config = config
	attached, err := u.eventExercises.List(ctx, event)
	if err != nil {
		return rules, previewFailure(err)
	}
	module := coverModel.Module(entry.ID, entry.IsEventScoped(), entry.ForkedFromExerciseID)
	for _, set := range attached {
		if set.DetachedAt != nil || set.SupersededAt != nil {
			continue
		}
		connected := entry
		if set.ExerciseID != entry.ID {
			if connected, err = u.exercises.GetByID(ctx, set.ExerciseID); err != nil {
				return rules, previewFailure(err)
			}
		}
		if coverModel.Module(connected.ID, connected.IsEventScoped(), connected.ForkedFromExerciseID) != module {
			continue
		}
		challenges, listErr := u.eventChallenges.List(ctx, set.ID)
		if listErr != nil {
			return rules, previewFailure(listErr)
		}
		for _, challenge := range challenges {
			rules.tasks[challenge.TaskID] = challenge
		}
	}
	return rules, nil
}

func (r previewRules) points(task exerciseModel.Task) int32 {
	// Only a task answered by a flag earns points; a choice, a text and a matching are just done, as for a team.
	if !previewScores(task) {
		return 0
	}
	if challenge, ok := r.tasks[task.ID]; ok {
		return challenge.Points
	}
	return demoTaskPoints
}

func (r previewRules) hintsEnabled(task exerciseModel.Task) bool {
	challenge, ok := r.tasks[task.ID]
	return !ok || challenge.HintsEnabled
}

func (r previewRules) hintCost(task exerciseModel.Task, hint uuid.UUID) int32 {
	challenge := r.tasks[task.ID]
	cost, _ := challenge.HintCost(hint)
	return cost
}

func (r previewRules) attemptLimit(task exerciseModel.Task) *int32 {
	limit := r.config.MaxFlagAttempts
	// The event's limit is for flags only; another task has a limit just when it was given its own (as for a team).
	if !previewScores(task) {
		limit = nil
	}
	return challengeAttempt.EffectiveAttemptLimit(limit, r.tasks[task.ID].MaxFlagAttempts)
}

func previewScores(task exerciseModel.Task) bool {
	return eventChallengeModel.TaskTypeOf(task) == eventChallengeModel.TaskTypeFlag
}

func (r previewRules) visibility() participantVisibility { return visibilityOf(r.config.Results) }

// hints are the hints of the task as the board lists them: level and price always, the text once opened.
func (r previewRules) hints(task exerciseModel.Task, run *preview.Run) []OwnHintView {
	out := make([]OwnHintView, 0, len(task.Hints))
	if !r.hintsEnabled(task) {
		return out
	}
	for _, hint := range task.Hints {
		view := OwnHintView{ID: hint.ID, Level: string(hint.Level), Cost: r.hintCost(task, hint.ID)}
		if run != nil {
			if at, ok := run.Hints[task.ID.String()][hint.ID.String()]; ok {
				text := hint.Text
				view.Unlocked, view.Content, view.UnlockedAt = true, &text, &at
				view.Cost = run.HintPaid[task.ID.String()][hint.ID.String()]
			}
		}
		out = append(out, view)
	}
	return out
}

// dress puts on a task of the demonstration board what a team sees of its own progress.
func (r previewRules) dress(view *OwnChallengeView, task exerciseModel.Task, run *preview.Run, solver SolverView) {
	visible := r.visibility()
	view.Points = r.points(task)
	view.HintsEnabled = r.hintsEnabled(task)
	view.Hints = r.hints(task, run)
	for i := range view.Hints {
		if view.Hints[i].Unlocked {
			view.Hints[i].UnlockedByName = solver.Name
		}
	}
	solved := false
	if run != nil {
		_, solved = run.Solved[task.ID.String()]
		view.HintCostTotal = run.HintTotal(task.ID)
		view.Read = run.Read[task.ID.String()]
	}
	if visible.solves.ShowsCount() && !task.IsTheory() {
		count := int64(0)
		if solved {
			count = 1
		}
		view.SolveCount = &count
	}
	if limit := r.attemptLimit(task); limit != nil && !solved && !task.IsTheory() {
		wrong := int64(0)
		if run != nil {
			wrong = run.Wrong(task.ID)
		}
		view.MaxAttempts, view.AttemptsLeft = limit, challengeAttempt.AttemptsLeft(limit, wrong)
		used := int32(wrong)
		view.AttemptsUsed = &used
	}
	if run == nil {
		return
	}
	if answer, ok := run.Answers[task.ID.String()]; ok && visible.team.ShowsLastAnswer() {
		view.LastAnswer = &LastAnswerView{Answer: answer.Value, Correct: answer.Correct, At: answer.At, ByName: solver.Name}
	}
	if solved {
		penalty := run.HintTotal(task.ID)
		points := max(view.Points-penalty, 0)
		view.AwardedPoints, view.HintPenalty = &points, &penalty
		if visible.team.ShowsLastAnswer() {
			view.SolvedBy = &solver
		}
	}
	if !visible.team.ShowsLastAnswer() {
		view.AttemptsUsed = nil
	}
}

// previewSolver is the person of the demonstration as its answers, hints and solves name them. The demonstration shows
// nothing real: never the name, the pseudonym or the account of who walks through it. The id stays the caller's own,
// so the page knows the rows are theirs.
func previewSolver(user uuid.UUID) SolverView {
	return SolverView{UserID: user, Name: usertext.DemonstrationParticipant}
}

// previewFinished says whether hints are free because the event is over.
func (u *EventUseCase) previewFinished(ctx context.Context, event uuid.UUID) bool {
	e, err := u.events.GetByID(ctx, event)
	return err == nil && e.Lifecycle.Status(time.Now()) == eventModel.LifecycleFinished
}

// MarkPreviewRead marks a theory task of the demonstration as read.
func (u *EventUseCase) MarkPreviewRead(ctx context.Context, event, user, selection, taskID uuid.UUID) error {
	_, err := u.withPreviewRun(ctx, event, user, selection, false, 0, func(_ context.Context, run *preview.Run, variant exerciseModel.Variant) error {
		task, e := previewTask(variant, taskID)
		if e != nil {
			return e
		}
		if !task.IsTheory() {
			return challengeAttempt.ErrAnswerInvalid.Err()
		}
		run.MarkRead(taskID)
		return nil
	})
	return err
}
