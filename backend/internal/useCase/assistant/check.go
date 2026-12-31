package assistant

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantRunRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The check of a module by solving it: a person starts it, the platform raises a test lab, Cyber Brain works through the tasks
// one after another as a participant would, the platform judges its answers. The driver is in check_drive.go.

type (
	// CheckStore keeps the checks and their tasks (assistantRunRepo.Repository); the state of a check itself is in RunStore.
	CheckStore interface {
		CreateCheck(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, maxActive int, now time.Time) error
		CheckTasks(ctx context.Context, run uuid.UUID) ([]assistantModel.SolveCheckTask, error)
		SaveCheckTask(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, now time.Time) error
		SetCheckSolver(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, now time.Time) (bool, error)
		SetCheckSolverRemoved(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, tokens int64, cost float64, now time.Time) error
		SetCheckClient(ctx context.Context, run uuid.UUID, client string, now time.Time) (bool, error)
		LatestCheck(ctx context.Context, exercise uuid.UUID) (assistantModel.Run, bool, error)
		ChecksWithSolvers(ctx context.Context, limit int) ([]uuid.UUID, error)
		SetCheckTell(ctx context.Context, run uuid.UUID, until time.Time) error
		ChecksToTell(ctx context.Context, limit int) ([]assistantModel.Run, error)
		IdleCheckLabs(ctx context.Context, now time.Time, limit int) ([]assistantModel.RunLab, error)
		CheckStamp(ctx context.Context, actor uuid.UUID, since time.Time) (time.Time, error)
	}

	// SolveCatalog is what a check takes from the exercise use case beside the lab itself (LabRunner).
	SolveCatalog interface {
		AuthorizeExercise(ctx context.Context, actor exerciseUseCase.Actor, id uuid.UUID, action exerciseUseCase.Action) (exerciseUseCase.Access, error)
		MaySolve(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (bool, error)
		AuthorizeSolving(ctx context.Context, actor exerciseUseCase.Actor) error
		SolvePlanOf(ctx context.Context, versionID, variantID uuid.UUID) (exerciseUseCase.SolvePlan, error)
		SolveContentHash(ctx context.Context, exerciseID uuid.UUID) (string, error)
		SolveBriefOf(ctx context.Context, owner, deployID, taskID uuid.UUID) (exerciseUseCase.SolveBrief, error)
		JudgeSolveAnswer(ctx context.Context, owner, deployID, taskID uuid.UUID, value string) (exerciseUseCase.SolveJudgement, error)
		SolveStateCheck(ctx context.Context, owner, deployID, taskID uuid.UUID) (soon bool, err error)
		SolveStatePassed(ctx context.Context, owner, deployID, taskID uuid.UUID) (passed, known bool, err error)
	}

	// CheckInput is a check to start. Session is the chat it is told to ("" without one); Tasks names the tasks to check, all of
	// them when empty.
	CheckInput struct {
		ExerciseID, VersionID, VariantID uuid.UUID
		Session                          string
		Tasks                            []string
	}

	// CheckView is the last check of a module, for who may edit it.
	CheckView struct {
		// Available: the connected Cyber Brain solves tasks and the reader may work with it.
		Available bool
		// Run is nil when the module was never checked.
		Run   *assistantModel.Run
		Tasks []assistantModel.SolveCheckTask
		// Changed: the module is not what was checked any more.
		Changed bool
	}

	// solverAnswer is whether the brain solves tasks, as it said last.
	solverAnswer struct {
		endpoint string
		at       time.Time
		solves   bool
	}
)

// checksReady: checks can be read and stopped.
func (u *UseCase) checksReady() error {
	if u.checks == nil || u.solve == nil {
		return assistantModel.ErrAssistantUnavailable.Err()
	}
	return u.runsReady()
}

// solves says whether the connected brain makes solving runs. It asks for the limits of the server, which costs nothing, and
// keeps the answer for checkTTL.
func (u *UseCase) solves(ctx context.Context) bool {
	conn, found, err := u.current(ctx)
	if err != nil || !found {
		return false
	}
	u.solverMu.Lock()
	defer u.solverMu.Unlock()
	if u.solver.endpoint == conn.GRPCEndpoint && u.now().Sub(u.solver.at) < checkTTL && !u.solver.at.IsZero() {
		return u.solver.solves
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), checkTimeout)
	defer cancel()
	answer := solverAnswer{endpoint: conn.GRPCEndpoint, at: u.now()}
	if client, clientErr := u.modelsClient(ctx); clientErr == nil && client != nil {
		if state, stateErr := client.ServerState(ctx); stateErr == nil {
			// Without a limit nothing is said against it: the start tells then.
			answer.solves = state.GetLimits() == nil || state.GetLimits().Runs == nil || state.GetLimits().GetRuns() > 0
		}
	}
	u.solver = answer
	return answer.solves
}

// noSolver remembers that the brain refused to make solving runs at all.
func (u *UseCase) noSolver() {
	u.solverMu.Lock()
	defer u.solverMu.Unlock()
	u.solver.solves, u.solver.at = false, u.now()
}

// StartCheck starts a check of one variant as the actor: the test lab is deployed as their own test (the same path, limits and
// authorization), and the leader has the tasks solved in it. A module has at most one active check, a user a few runs.
func (u *UseCase) StartCheck(ctx context.Context, actor exerciseUseCase.Actor, in CheckInput) (CheckView, error) {
	none := CheckView{}
	if err := u.checksReady(); err != nil {
		return none, err
	}
	if err := u.labs.AuthorizeTestDeploy(ctx, actor, in.ExerciseID, in.VersionID, in.VariantID); err != nil {
		return none, err
	}
	if err := u.solve.AuthorizeSolving(ctx, actor); err != nil {
		return none, err
	}
	if !u.solves(ctx) {
		return none, assistantModel.ErrAssistantUnavailable.Err()
	}
	if err := u.chatOfModule(ctx, actor.UserID, in.Session, in.ExerciseID); err != nil {
		return none, err
	}
	plan, err := u.solve.SolvePlanOf(ctx, in.VersionID, in.VariantID)
	if err != nil {
		return none, err
	}
	tasks := checkTasks(plan.Tasks, in.Tasks)
	left := 0
	for _, t := range tasks {
		if t.State != assistantModel.SolveDone {
			left++
		}
	}
	if left == 0 {
		return none, assistantModel.ErrAssistantCheckNothing.Err()
	}
	if last, found, lastErr := u.checks.LatestCheck(ctx, in.ExerciseID); lastErr != nil {
		return none, model.ErrPlatform.WithError(lastErr).WithMessage("Failed to read the last check").Err()
	} else if found && last.State.Active() {
		return none, assistantModel.ErrAssistantCheckActive.Err()
	}
	if n, countErr := u.runs.CountActiveOf(ctx, actor.UserID); countErr != nil {
		return none, model.ErrPlatform.WithError(countErr).WithMessage("Failed to count the runs").Err()
	} else if n >= u.maxActive {
		return none, assistantModel.ErrAssistantRunLimit.Err()
	}
	length := min(assistantModel.SolveCheckTime, labReadyTimeout+time.Duration(left)*assistantModel.SolveTaskTime)
	target, err := u.labs.RunTarget(ctx, in.VersionID, in.VariantID, length)
	if err != nil {
		return none, err
	}
	if target.Lease > 0 {
		length = min(length, target.Lease)
	}
	handle, err := u.labs.DeployVariantTest(ctx, actor.UserID, in.VersionID, in.VariantID, target.Lease)
	if err != nil {
		return none, err
	}
	deployID, err := uuid.FromString(handle.Group)
	if err != nil {
		return none, model.ErrPlatform.WithError(err).WithMessage("The test deploy has no id").Err()
	}
	now := u.now().UTC()
	run := assistantModel.Run{
		ID: uuid.Must(uuid.NewV7()), ExerciseID: in.ExerciseID, VersionID: in.VersionID, VariantID: in.VariantID, DeployID: deployID,
		Actor: actor.UserID, Role: assistantModel.RoleCheck, State: assistantModel.RunStarting, CreatedAt: now, UpdatedAt: now,
		ExpiresAt: now.Add(length), SessionID: in.Session, ContentHash: plan.ContentHash,
	}
	if err = u.checks.CreateCheck(ctx, run, tasks, u.maxActive, now); err != nil {
		u.dropLab(ctx, actor.UserID, deployID)
		switch {
		case errors.Is(err, assistantRunRepo.ErrActive):
			return none, assistantModel.ErrAssistantCheckActive.Err()
		case errors.Is(err, assistantRunRepo.ErrLimit):
			return none, assistantModel.ErrAssistantRunLimit.Err()
		}
		return none, model.ErrPlatform.WithError(err).WithMessage("Failed to save the check").Err()
	}
	return CheckView{Available: true, Run: &run, Tasks: tasks}, nil
}

// chatOfModule: a check is told only to the person's own chat, and only about the module that chat made.
func (u *UseCase) chatOfModule(ctx context.Context, user uuid.UUID, session string, exercise uuid.UUID) error {
	if session == "" {
		return nil
	}
	if u.saves == nil {
		return assistantModel.ErrAssistantUnavailable.Err()
	}
	save, found, err := u.saves.Get(ctx, session, user)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the assistant save").Err()
	}
	if !found || save.ExerciseID != exercise {
		return assistantModel.ErrAssistantNotFound.Err()
	}
	return nil
}

// checkTasks makes the tasks of a check: the named ones with those they wait for (all when none is named), in the order of the
// module. What cannot be solved is settled at once.
func checkTasks(all []exerciseUseCase.SolveTask, names []string) []assistantModel.SolveCheckTask {
	wanted := make([]bool, len(all))
	var want func(i int)
	want = func(i int) {
		if wanted[i] {
			return
		}
		wanted[i] = true
		for j, t := range all {
			if slices.Contains(all[i].Requires, t.Key) {
				want(j)
			}
		}
	}
	for i, t := range all {
		if len(names) == 0 || slices.Contains(names, t.Name) {
			want(i)
		}
	}
	var out []assistantModel.SolveCheckTask
	solvable := 0
	for i, t := range all {
		if !wanted[i] {
			continue
		}
		task := assistantModel.SolveCheckTask{
			Position: len(out), TaskID: t.ID, Key: t.Key, Name: t.Name, Requires: t.Requires, ByState: t.State, State: assistantModel.SolvePending,
		}
		reason := ""
		if t.WebOnly {
			reason = assistantModel.SolveReasonWeb
		} else if solvable++; solvable > assistantModel.SolveCheckTasks {
			reason = assistantModel.SolveReasonLimit
		}
		if reason != "" {
			task.State, task.Outcome, task.Reason = assistantModel.SolveDone, assistantModel.SolveUnchecked, reason
		}
		out = append(out, task)
	}
	return out
}

// Check is the last check of a module, for who may edit it: the record of the steps shows what a solution looks like.
func (u *UseCase) Check(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (CheckView, error) {
	none := CheckView{}
	if err := u.checksReady(); err != nil {
		if errors.Is(err, assistantModel.ErrAssistantUnavailable.Err()) {
			return none, nil // no Cyber Brain here: there is nothing to offer
		}
		return none, err
	}
	if _, err := u.solve.AuthorizeExercise(ctx, actor, exerciseID, exerciseUseCase.ActionWrite); err != nil {
		return none, err
	}
	run, found, err := u.checks.LatestCheck(ctx, exerciseID)
	if err != nil {
		return none, model.ErrPlatform.WithError(err).WithMessage("Failed to read the last check").Err()
	}
	may, err := u.solve.MaySolve(ctx, actor, exerciseID)
	if err != nil {
		return none, err
	}
	out := CheckView{Available: may && u.solves(ctx)}
	if !found {
		return out, nil
	}
	if out.Tasks, err = u.checks.CheckTasks(ctx, run.ID); err != nil {
		return none, model.ErrPlatform.WithError(err).WithMessage("Failed to read the tasks of the check").Err()
	}
	hash, err := u.solve.SolveContentHash(ctx, exerciseID)
	if err != nil {
		return none, err
	}
	out.Run, out.Changed = &run, hash != run.ContentHash
	return out, nil
}

// StopCheck ends the active check of a module at once: the solving run is removed at Cyber Brain here, so it costs nothing more
// and its place is free, and the leader takes the lab down. Without an active check nothing changes.
func (u *UseCase) StopCheck(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (CheckView, error) {
	none := CheckView{}
	if err := u.checksReady(); err != nil {
		return none, err
	}
	if _, err := u.solve.AuthorizeExercise(ctx, actor, exerciseID, exerciseUseCase.ActionWrite); err != nil {
		return none, err
	}
	run, found, err := u.checks.LatestCheck(ctx, exerciseID)
	if err != nil {
		return none, model.ErrPlatform.WithError(err).WithMessage("Failed to read the last check").Err()
	}
	if found && run.State.Active() {
		if _, err = u.runs.Close(ctx, run.ID, assistantModel.RunStopped, "", u.now().UTC()); err != nil {
			return none, model.ErrPlatform.WithError(err).WithMessage("Failed to stop the check").Err()
		}
		tasks, listErr := u.checks.CheckTasks(ctx, run.ID)
		if listErr != nil {
			log.Warn().Err(listErr).Msg("The tasks of a stopped check were not read; the leader ends their runs")
		}
		for i := range tasks {
			if tasks[i].SolverLeft() {
				u.removeSolver(context.WithoutCancel(ctx), run, &tasks[i])
			}
		}
	}
	return u.Check(ctx, actor, exerciseID)
}

// CheckRevision moves whenever a check moves that the person started lately; the signals of the sites carry it.
func (u *UseCase) CheckRevision(ctx context.Context, user uuid.UUID) (string, error) {
	if u.checks == nil {
		return "", assistantModel.ErrAssistantUnavailable.Err()
	}
	stamp, err := u.checks.CheckStamp(ctx, user, u.now().Add(-24*time.Hour))
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to read the checks").Err()
	}
	return exerciseModel.FormatRevision(stamp), nil
}
