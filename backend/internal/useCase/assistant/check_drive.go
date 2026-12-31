package assistant

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync/atomic"
	"time"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	cbclient "github.com/cybericebox/cyber-brain-api/client"
	cbrun "github.com/cybericebox/cyber-brain-api/run"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const (
	// checkGrace is how long an unreachable brain is waited for before a check fails: the runs are paid for, so it is longer
	// than that of a run that costs nothing.
	checkGrace = 10 * time.Minute
	// stopWait is how long the result of a run is waited for after it was told to stop.
	stopWait = 30 * time.Second
	// removeTimeout bounds the removal of one solving run.
	removeTimeout = 10 * time.Second
	// placePolls and statePolls are how many polls pass between two asks for a free place, and how many are spent on a state of
	// the lab that has not passed yet.
	placePolls = 5
	statePolls = 30
	// judgeAttempts is how often an answer that could not be checked is tried again.
	judgeAttempts = 5
	// progressEvery is how often the progress of a task is stored.
	progressEvery = 2 * time.Second
	// solverForgotten is when a solving run whose address was never learned is taken for gone.
	solverForgotten = 6 * time.Hour
	// minHidden is the shortest accepted answer that is taken out of the steps: a shorter one is an ordinary word or number.
	minHidden = 4
	hidden    = "•••"
)

// Nothing here logs an answer, a step or the VPN configuration: errors of the brain are logged by their code only.
func codeOf(err error) string {
	var api *cbchat.Error
	if errors.As(err, &api) {
		return string(api.Code)
	}
	return status.Code(err).String()
}

// unreachable: the brain does not answer now; asking again may help.
func unreachable(err error) bool {
	return errors.Is(err, cbchat.ErrUnreachable) || errors.Is(err, cbchat.ErrUnavailable) || errors.Is(err, cbchat.ErrAsleep) ||
		errors.Is(err, cbchat.ErrRateLimited) || errors.Is(err, assistantModel.ErrAssistantBrainUnreachable.Err()) || errors.Is(err, context.DeadlineExceeded)
}

// solverClient is the client of the connected brain and the subject the actor's runs are made for.
func (u *UseCase) solverClient(ctx context.Context, actor uuid.UUID) (*cbclient.Client, string, error) {
	client, err := u.modelsClient(ctx)
	if err != nil {
		return nil, "", err
	}
	if client == nil {
		return nil, "", assistantModel.ErrAssistantUnavailable.Err()
	}
	subject, err := u.Subject(ctx, actor)
	return client, subject, err
}

// check is one step of a check; the state of everything is in the store, so a new leader goes on.
func (d *runDriver) check(ctx context.Context, run assistantModel.Run) time.Duration {
	if d.u.checksReady() != nil {
		return d.backoff()
	}
	switch run.State {
	case assistantModel.RunStarting:
		return d.checkStarting(ctx, run)
	case assistantModel.RunRunning:
		return d.checkRunning(ctx, run)
	}
	return d.checkClosing(ctx, run)
}

func (d *runDriver) checkStarting(ctx context.Context, run assistantModel.Run) time.Duration {
	u, now := d.u, d.u.now()
	state, err := u.labs.TestLabState(ctx, run.Actor, run.DeployID)
	switch {
	case err != nil:
		log.Warn().Err(err).Msg("Reading the lab of a check failed")
		return d.backoff()
	case state.Gone || state.Failed:
		_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureLabFailed)
		return 0
	case !state.Ready:
		if now.Sub(run.CreatedAt) > labReadyTimeout {
			_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureLabNotReady)
			return 0
		}
		return u.runPoll
	}
	if _, err = u.runs.SetRunning(ctx, run.ID, now.UTC()); err != nil {
		log.Warn().Err(err).Msg("Marking a check as running failed")
		return d.backoff()
	}
	d.pause = 0
	return 0
}

// checkRunning takes the first task that is not done and has it solved.
func (d *runDriver) checkRunning(ctx context.Context, run assistantModel.Run) time.Duration {
	u := d.u
	if !u.now().Before(run.ExpiresAt) {
		_ = d.close(ctx, run, assistantModel.RunFinished, assistantModel.FailureTimeout)
		return 0
	}
	tasks, err := u.checks.CheckTasks(ctx, run.ID)
	if err != nil {
		log.Warn().Err(err).Msg("Reading the tasks of a check failed")
		return d.backoff()
	}
	next := -1
	solved := map[string]bool{}
	for i := range tasks {
		t := &tasks[i]
		if t.State == assistantModel.SolveDone {
			solved[t.Key] = t.Outcome == assistantModel.SolveSolved
			if t.SolverLeft() {
				u.removeSolver(ctx, run, t) // one that is left is tried again, and by the sweep after the check
			}
		} else if next < 0 {
			next = i
		}
	}
	if next < 0 {
		_ = d.close(ctx, run, assistantModel.RunFinished, "")
		return 0
	}
	t := &tasks[next]
	if t.State == assistantModel.SolvePending {
		// The client of the task before this one is gone before another is made.
		if !d.revokeClient(ctx, run) {
			return d.backoff()
		}
		for _, key := range t.Requires {
			if !solved[key] {
				return d.settle(ctx, run, t, assistantModel.SolveLocked, "")
			}
		}
	}
	// A stop, the end of the check or a lab that is gone cuts whatever is waited for.
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go d.watchCheck(ctx, cancel, run)
	return d.solveTask(ctx, run, tasks, t)
}

func (d *runDriver) watchCheck(ctx context.Context, cancel context.CancelFunc, run assistantModel.Run) {
	u := d.u
	poll := time.NewTicker(u.runPoll)
	defer poll.Stop()
	for n := 1; ; n++ {
		select {
		case <-ctx.Done():
			return
		case <-poll.C:
		}
		if r, found, err := u.runs.Get(ctx, run.ID); err == nil && (!found || r.State != assistantModel.RunRunning) {
			cancel()
			return
		}
		if n%labWatchPolls != 0 {
			continue
		}
		if state, err := u.labs.TestLabState(ctx, run.Actor, run.DeployID); err == nil && (state.Gone || state.Failed) {
			_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureLabFailed)
			cancel()
			return
		}
	}
}

// revokeClient takes the WireGuard client of the last task away; false: it has to be tried again.
func (d *runDriver) revokeClient(ctx context.Context, run assistantModel.Run) bool {
	if run.AccessClient == "" {
		return true
	}
	if err := d.u.labs.RevokeLabClient(ctx, run.Actor, run.DeployID, run.AccessClient); err != nil {
		log.Warn().Err(err).Msg("Revoking the VPN client of a check failed; trying again")
		return false
	}
	if _, err := d.u.checks.SetCheckClient(ctx, run.ID, "", d.u.now().UTC()); err != nil {
		log.Warn().Err(err).Msg("Recording that the VPN client of a check is gone failed; trying again")
		return false
	}
	return true
}

// brainDown is what a step does while the brain does not answer: it waits, and fails the check once that has lasted checkGrace.
func (d *runDriver) brainDown(ctx context.Context, run assistantModel.Run) time.Duration {
	if ctx.Err() != nil {
		return 0
	}
	now := d.u.now()
	if d.downSince.IsZero() {
		d.downSince = now
	}
	if now.Sub(d.downSince) >= checkGrace {
		_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureBrainUnreachable)
		return 0
	}
	return d.backoff()
}

// solveTask makes the solving run of a task, gives it the task and follows it to its end. Every step may be repeated: a run that
// is still there is gone on with, never paid for twice.
func (d *runDriver) solveTask(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, t *assistantModel.SolveCheckTask) time.Duration {
	u := d.u
	client, subject, err := u.solverClient(ctx, run.Actor)
	if err != nil {
		if errors.Is(err, assistantModel.ErrAssistantUnavailable.Err()) {
			_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureStartRefused)
			return 0
		}
		return d.brainDown(ctx, run)
	}
	if !t.SolverLeft() {
		t.RequestID, t.SolverID, t.SolverAddress, t.SolverEndsAt, t.SolverRemoved = uuid.Must(uuid.NewV4()).String(), "", "", time.Time{}, false
		going, setErr := u.checks.SetCheckSolver(ctx, run.ID, *t, u.now().UTC())
		if setErr != nil {
			log.Warn().Err(setErr).Msg("Recording the solving run of a task failed")
			return d.backoff()
		}
		if !going {
			return 0 // the check is ending
		}
	}
	if t.State != assistantModel.SolveRunning {
		t.State = assistantModel.SolveRunning
		if err = d.saveTask(ctx, run, t); err != nil {
			return d.backoff()
		}
	}
	if t.SolverID == "" {
		one, startErr := client.StartRun(ctx, subject, t.RequestID)
		if startErr != nil {
			return d.startRefused(ctx, run, startErr)
		}
		ref := one.Ref()
		t.SolverID, t.SolverAddress, t.SolverEndsAt = ref.ID, ref.Address, ref.EndsAt
		// Recorded even when the check was stopped meanwhile, so that the run is removed.
		if _, err = u.checks.SetCheckSolver(context.WithoutCancel(ctx), run.ID, *t, u.now().UTC()); err != nil {
			log.Warn().Err(err).Msg("Recording the address of a solving run failed")
			return d.backoff()
		}
	}
	handle, err := client.Run(cbclient.RunRef{ID: t.SolverID, Subject: subject, Address: t.SolverAddress, EndsAt: t.SolverEndsAt})
	if err != nil {
		log.Warn().Str("code", codeOf(err)).Msg("The address of a solving run cannot be used")
		return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonService)
	}
	if t.StartedAt.IsZero() {
		if wait, going := d.handOver(ctx, run, t, handle); !going {
			return wait
		}
	}
	return d.follow(ctx, run, tasks, t, handle)
}

// startRefused: a full brain is asked again with the same request until there is a place.
func (d *runDriver) startRefused(ctx context.Context, run assistantModel.Run, err error) time.Duration {
	if limit, _ := cbclient.LimitOf(err); limit != "" {
		d.downSince = time.Time{}
		return placePolls * d.u.runPoll
	}
	if unreachable(err) || ctx.Err() != nil {
		return d.brainDown(ctx, run)
	}
	if status.Code(err) == codes.Unimplemented {
		d.u.noSolver()
	}
	log.Warn().Str("code", codeOf(err)).Msg("The brain refused a solving run")
	_ = d.close(ctx, run, assistantModel.RunFailed, assistantModel.FailureStartRefused)
	return 0
}

// handOver gives the run its files, its way into the lab and the text of the task. going is false when the step has to be left.
func (d *runDriver) handOver(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask, handle *cbclient.Run) (wait time.Duration, going bool) {
	u := d.u
	refused := func(err error, reason string) (time.Duration, bool) {
		if unreachable(err) || ctx.Err() != nil {
			return d.brainDown(ctx, run), false
		}
		log.Warn().Str("code", codeOf(err)).Msg("A solving run did not take its task")
		return d.settle(ctx, run, t, assistantModel.SolveUnchecked, reason), false
	}
	brief, err := u.solve.SolveBriefOf(ctx, run.Actor, run.DeployID, t.TaskID)
	if err != nil {
		log.Warn().Err(err).Msg("Building the text of a task for a check failed")
		if d.failed(ctx) {
			return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonLab), false
		}
		return d.backoff(), false
	}
	for _, f := range brief.Files {
		err = handle.PutFile(ctx, f.Name, int64(len(f.Data)), func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(f.Data)), nil })
		if err != nil && !startedBefore(err) {
			return refused(err, assistantModel.SolveReasonService)
		}
	}
	if brief.Joins {
		config, configErr := d.checkClient(ctx, run, t)
		switch {
		case errors.Is(configErr, errCheckEnding):
			return 0, false
		case configErr != nil:
			// The error of the laboratory is logged, never the configuration.
			log.Warn().Err(configErr).Msg("Making the VPN client of a check failed")
			if d.failed(ctx) {
				return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonNetwork), false
			}
			return d.backoff(), false
		case !exerciseUseCase.PrivateNetworksOnly(config):
			return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonNetwork), false
		}
		if err = handle.JoinNetwork(ctx, config); err != nil && !startedBefore(err) {
			return refused(err, assistantModel.SolveReasonNetwork)
		}
	}
	if err = handle.Start(ctx, brief.Text); err != nil {
		return refused(err, assistantModel.SolveReasonService)
	}
	t.StartedAt = u.now().UTC()
	if err = d.saveTask(ctx, run, t); err != nil {
		return d.backoff(), false
	}
	d.pause, d.downSince, d.fails = 0, time.Time{}, 0
	return 0, true
}

// startedBefore: the run has the whole task already; the answer to its start was lost.
func startedBefore(err error) bool {
	var api *cbchat.Error
	return errors.As(err, &api) && api.Code == cbrun.CodeStarted
}

// failed counts a step that failed on the platform's side; true once it failed too often.
func (d *runDriver) failed(ctx context.Context) bool {
	if ctx.Err() != nil {
		return false
	}
	d.fails++
	if d.fails < mintAttempts {
		return false
	}
	d.fails = 0
	return true
}

var errCheckEnding = errors.New("the check is ending")

// checkClient makes the WireGuard client of a task: recorded first, so a crash leaves one that is known and revoked. The
// configuration goes to the run alone; after a restart it is made again.
func (d *runDriver) checkClient(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask) (string, error) {
	id, err := uuid.FromString(t.RequestID)
	if err != nil {
		return "", err
	}
	name := runClientName(id)
	going, err := d.u.checks.SetCheckClient(ctx, run.ID, name, d.u.now().UTC())
	if err != nil {
		return "", err
	}
	if !going {
		return "", errCheckEnding
	}
	return d.u.labs.MintLabClient(ctx, run.Actor, run.DeployID, name)
}

// follow reads a run from its beginning, judges its answers and settles the task. What was judged before is judged the same.
func (d *runDriver) follow(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, t *assistantModel.SolveCheckTask, handle *cbclient.Run) time.Duration {
	u := d.u
	end := t.StartedAt.Add(assistantModel.SolveTaskTime)
	for _, limit := range []time.Time{run.ExpiresAt, t.SolverEndsAt} {
		if !limit.IsZero() && limit.Before(end) {
			end = limit
		}
	}
	left := max(end.Sub(u.now()), 0)
	readCtx, cancel := context.WithTimeout(ctx, left+stopWait)
	defer cancel()
	stop := func() {
		if err := handle.Stop(readCtx); err != nil && readCtx.Err() == nil {
			log.Warn().Str("code", codeOf(err)).Msg("A solving run was not told to stop")
		}
	}
	var over atomic.Bool
	timer := time.AfterFunc(left, func() { over.Store(true); stop() })
	defer timer.Stop()

	var (
		recorder cbrun.Recorder
		found    string // the accepted answer, for the record to leave out
		readErr  error
		saved    = time.Now()
	)
	for event, err := range handle.Events(readCtx, 0) {
		if err != nil {
			readErr = err
			break
		}
		payload, decodeErr := event.Decode()
		if decodeErr != nil || recorder.Add(event) != nil {
			continue
		}
		d.downSince, d.pause = time.Time{}, 0
		switch v := payload.(type) {
		case *cbrun.Step:
			t.Steps, t.Tokens = max(t.Steps, v.Number), max(t.Tokens, t.TokensBefore+int64(v.Tokens))
			if time.Since(saved) >= progressEvery {
				saved = time.Now()
				_ = d.saveTask(readCtx, run, t)
			}
		case *cbrun.Answer:
			judgement, judgeErr := d.judgeSolve(readCtx, run, tasks, t, *v)
			if judgeErr != nil {
				if ctx.Err() != nil {
					return 0
				}
				if readCtx.Err() == nil {
					return d.backoff() // the run is read again from its beginning
				}
				break
			}
			recorder.Judged(v.Number, judgement)
			if judgement == cbrun.Accepted {
				found = v.Value
			}
			// Another judgement of the same answer cannot be given: the brain keeps the first one.
			if err = handle.Judge(readCtx, v.Number, judgement); err != nil && !errors.Is(err, cbchat.ErrConflict) {
				readErr = err
			}
			if judgement != cbrun.Accepted && t.Tries >= assistantModel.SolveTaskTries {
				stop()
			}
		case *cbrun.Result:
			return d.result(ctx, run, t, *v, &recorder, found, over.Load())
		}
		if readErr != nil {
			break
		}
	}
	switch {
	case ctx.Err() != nil:
		return 0
	case over.Load() || readCtx.Err() != nil:
		if hasAccepted(t) {
			return d.settle(ctx, run, t, assistantModel.SolveSolved, "")
		}
		return d.settle(ctx, run, t, assistantModel.SolveUnsolved, assistantModel.SolveReasonTime)
	case errors.Is(readErr, cbchat.ErrNotReady) && !t.Remade:
		return d.remake(ctx, run, t)
	case unreachable(readErr) || readErr == nil:
		return d.brainDown(ctx, run)
	}
	log.Warn().Str("code", codeOf(readErr)).Msg("A solving run was lost")
	return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonService)
}

// remake: the run was restarted and has forgotten everything. It is removed and made again, once for a task.
func (d *runDriver) remake(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask) time.Duration {
	if !d.u.removeSolver(ctx, run, t) {
		return d.brainDown(ctx, run)
	}
	t.Remade, t.StartedAt, t.Judged, t.TokensBefore = true, time.Time{}, nil, t.Tokens
	if err := d.saveTask(ctx, run, t); err != nil {
		return d.backoff()
	}
	return 0 // the next step asks for a new one: the old request is over
}

func hasAccepted(t *assistantModel.SolveCheckTask) bool {
	for _, j := range t.Judged {
		if j.Judgement == string(cbrun.Accepted) {
			return true
		}
	}
	return false
}

// judgeSolve says what an answer is worth and keeps it before the run is told, so a repeat is told the same.
func (d *runDriver) judgeSolve(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, t *assistantModel.SolveCheckTask, in cbrun.Answer) (cbrun.Judgement, error) {
	u := d.u
	for _, j := range t.Judged {
		if j.Number == in.Number {
			return cbrun.Judgement(j.Judgement), nil
		}
	}
	// The pace of a participant holds for the run as well: an answer over it waits.
	for {
		var recent []assistantModel.RunAnswer
		for _, other := range tasks {
			for _, j := range other.Judged {
				if j.At.After(challengeAttempt.TeamRateLimit.Since(u.now())) {
					recent = append(recent, assistantModel.RunAnswer{SubtaskRef: other.TaskID.String(), At: j.At})
				}
			}
		}
		wait := AnswerDelay(recent, t.TaskID.String(), u.now())
		if wait <= 0 {
			break
		}
		if !sleep(ctx, wait) {
			return "", ctx.Err()
		}
	}
	judgement, err := d.worth(ctx, run, t, in.Value)
	if err != nil {
		return "", err
	}
	t.Judged = append(t.Judged, assistantModel.SolveJudged{Number: in.Number, Judgement: string(judgement), At: u.now().UTC()})
	if judgement == cbrun.Rejected {
		t.Tries++
	}
	return judgement, d.saveTask(ctx, run, t)
}

func (d *runDriver) worth(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask, value string) (cbrun.Judgement, error) {
	u := d.u
	if t.ByState {
		// Any answer means "look now". The laboratory needs a moment to check; when it does not check soon, what it found before
		// says nothing about this answer: only a passed state counts then.
		soon, seen := false, false
		for n, looked := 0, 0; ; n++ {
			if !soon {
				var err error
				if soon, err = u.solve.SolveStateCheck(ctx, run.Actor, run.DeployID, t.TaskID); err != nil {
					log.Warn().Err(err).Msg("Asking a lab to check a state failed")
				}
			}
			passed, known, err := u.solve.SolveStatePassed(ctx, run.Actor, run.DeployID, t.TaskID)
			if err != nil {
				log.Warn().Err(err).Msg("Reading the state of a lab for a check failed")
			}
			seen = seen || known
			switch {
			case passed:
				return cbrun.Accepted, nil
			case soon && seen && looked >= statePolls:
				return cbrun.Rejected, nil
			case n >= 2*statePolls:
				return cbrun.Unknown, nil
			}
			if soon {
				looked++
			}
			if !sleep(ctx, u.runPoll) {
				return "", ctx.Err()
			}
		}
	}
	for n := 1; ; n++ {
		judged, err := u.solve.JudgeSolveAnswer(ctx, run.Actor, run.DeployID, t.TaskID, value)
		if err == nil {
			return cbrun.Judgement(judged), nil
		}
		if n >= judgeAttempts {
			log.Warn().Msg("An answer of a check could not be judged")
			return cbrun.Unknown, nil
		}
		if !sleep(ctx, u.runPause) {
			return "", ctx.Err()
		}
	}
}

// result settles a task by the result of its run. Whether it is solved is what the platform judged, not what the run says.
func (d *runDriver) result(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask, result cbrun.Result, recorder *cbrun.Recorder, found string, over bool) time.Duration {
	u := d.u
	t.Steps, t.Tokens, t.ExpectedMinutes = max(t.Steps, result.Steps), max(t.Tokens, t.TokensBefore+int64(result.Tokens)), max(result.ExpectedMinutes, 0)
	solved := hasAccepted(t)
	if !solved && t.ByState {
		solved, _, _ = u.solve.SolveStatePassed(ctx, run.Actor, run.DeployID, t.TaskID)
	}
	variant := 0
	if plan, err := u.solve.SolvePlanOf(ctx, run.VersionID, run.VariantID); err == nil {
		variant = plan.Number
	}
	if report, ok := recorder.Report(t.Name, variant); ok {
		report.Result.Solved = solved
		if raw, err := json.Marshal(withoutAnswer(report, found)); err == nil {
			t.Report = raw
		}
	}
	unknown := len(t.Judged) > 0 && t.Judged[len(t.Judged)-1].Judgement == string(cbrun.Unknown)
	switch {
	case solved:
		return d.settle(ctx, run, t, assistantModel.SolveSolved, "")
	case unknown:
		return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonJudge)
	case over:
		return d.settle(ctx, run, t, assistantModel.SolveUnsolved, assistantModel.SolveReasonTime)
	case t.Tries >= assistantModel.SolveTaskTries:
		return d.settle(ctx, run, t, assistantModel.SolveUnsolved, assistantModel.SolveReasonTries)
	case result.CleanEnd:
		return d.settle(ctx, run, t, assistantModel.SolveUnsolved, "")
	}
	return d.settle(ctx, run, t, assistantModel.SolveUnchecked, assistantModel.SolveReasonService)
}

// withoutAnswer takes the accepted answer out of a record: the record is kept, a right answer is not.
func withoutAnswer(report cbrun.Report, found string) cbrun.Report {
	for i, a := range report.Answers {
		if a.Judgement == cbrun.Accepted {
			report.Answers[i].Value = hidden
		}
	}
	report.Result.Answer = ""
	hide := func(text string) string {
		if found = strings.TrimSpace(found); len(found) < minHidden {
			return text
		}
		return strings.ReplaceAll(text, found, hidden)
	}
	for i := range report.Steps {
		report.Steps[i].Label, report.Steps[i].Preview = hide(report.Steps[i].Label), hide(report.Steps[i].Preview)
	}
	report.Result.Reason = hide(report.Result.Reason)
	return report
}

func (d *runDriver) saveTask(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask) error {
	err := d.u.checks.SaveCheckTask(ctx, run.ID, *t, d.u.now().UTC())
	if err != nil && ctx.Err() == nil {
		log.Warn().Err(err).Msg("Storing a task of a check failed")
	}
	return err
}

// settle ends a task: its outcome is kept, and its run is removed at the brain.
func (d *runDriver) settle(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask, outcome assistantModel.SolveOutcome, reason string) time.Duration {
	if ctx.Err() != nil {
		return 0 // the check is ending: its teardown says what became of the task
	}
	if now, found, err := d.u.runs.Get(ctx, run.ID); err == nil && (!found || now.State != assistantModel.RunRunning) {
		return 0 // likewise: a run removed by a stop looks lost here
	}
	t.State, t.Outcome, t.Reason, t.FinishedAt = assistantModel.SolveDone, outcome, reason, d.u.now().UTC()
	if err := d.saveTask(ctx, run, t); err != nil {
		return d.backoff()
	}
	if t.SolverLeft() {
		d.u.removeSolver(ctx, run, t)
	}
	d.pause, d.fails = 0, 0
	return 0
}

// removeSolver removes the solving run of a task at the brain and keeps what it used. Removing it twice does no harm; false: it
// has to be tried again.
func (u *UseCase) removeSolver(ctx context.Context, run assistantModel.Run, t *assistantModel.SolveCheckTask) bool {
	ctx, cancel := context.WithTimeout(ctx, removeTimeout)
	defer cancel()
	client, subject, err := u.solverClient(ctx, run.Actor)
	if err != nil {
		return false
	}
	id := t.SolverID
	var tokens int64
	var cost float64
	if id == "" {
		// Asked for, and the answer never came: the same request names the run that was made, if one was.
		one, startErr := client.StartRun(ctx, subject, t.RequestID)
		if unreachable(startErr) {
			return false
		}
		if startErr == nil {
			id = one.Ref().ID
		}
	}
	if id != "" {
		used, endErr := client.EndRun(ctx, subject, id)
		if endErr != nil {
			log.Warn().Str("code", codeOf(endErr)).Msg("A solving run was not removed; it is tried again")
			return false
		}
		tokens, cost = used.GetTokens(), max(used.GetCost(), 0)
	}
	if err = u.checks.SetCheckSolverRemoved(ctx, run.ID, *t, tokens, cost, u.now().UTC()); err != nil {
		log.Warn().Err(err).Msg("Recording that a solving run is gone failed")
		return false
	}
	t.SolverRemoved, t.Tokens, t.Cost = true, max(t.Tokens, t.TokensBefore+tokens), t.Cost+cost
	return true
}

// checkClosing takes a check down: its run at the brain, its VPN client, its lab. The brain is tried once and then left to the
// sweep, so it never keeps a lab; a step that fails on the platform's side is tried again.
func (d *runDriver) checkClosing(ctx context.Context, run assistantModel.Run) time.Duration {
	u := d.u
	tasks, err := u.checks.CheckTasks(ctx, run.ID)
	if err != nil {
		log.Warn().Err(err).Msg("Reading the tasks of a check failed")
		return d.backoff()
	}
	reported := false
	for i := range tasks {
		t := &tasks[i]
		if t.State != assistantModel.SolveDone {
			t.State, t.Outcome, t.Reason, t.FinishedAt = assistantModel.SolveDone, assistantModel.SolveUnchecked, leftReason(run), u.now().UTC()
			if err = d.saveTask(ctx, run, t); err != nil {
				return d.backoff()
			}
		}
		if t.SolverLeft() && !d.stopSent {
			u.removeSolver(ctx, run, t)
		}
		reported = reported || len(t.Report) > 0
	}
	d.stopSent = true
	if !d.revokeClient(ctx, run) {
		return d.backoff()
	}
	if err = u.labs.DestroyDeployTest(ctx, run.Actor, run.DeployID); err != nil && !errors.Is(err, exerciseModel.ErrTestDeployNotFound.Err()) {
		log.Warn().Err(err).Msg("Destroying the lab of a check failed; trying again")
		return d.backoff()
	}
	tell := run.SessionID != "" && reported && run.EndState != assistantModel.RunStopped
	if tell {
		run.TellUntil = u.now().UTC().Add(assistantModel.SolveTellWindow)
		if err = u.checks.SetCheckTell(ctx, run.ID, run.TellUntil); err != nil {
			log.Warn().Err(err).Msg("Recording that a chat is to be told of a check failed")
			return d.backoff()
		}
	}
	if _, err = u.runs.Finish(ctx, run.ID, u.now().UTC()); err != nil {
		log.Warn().Err(err).Msg("Finishing a check failed; trying again")
		return d.backoff()
	}
	if tell {
		u.tellCheck(ctx, run)
	}
	return 0
}

// leftReason is why a task was not checked when the check ended before it.
func leftReason(run assistantModel.Run) string {
	switch {
	case run.EndState == assistantModel.RunStopped:
		return assistantModel.SolveReasonStopped
	case run.FailureReason == assistantModel.FailureLabFailed || run.FailureReason == assistantModel.FailureLabNotReady:
		return assistantModel.SolveReasonLab
	case run.FailureReason == assistantModel.FailureTimeout:
		return assistantModel.SolveReasonTime
	}
	return assistantModel.SolveReasonService
}

// tellCheck gives the chat of a check the records of its runs. The id of the check makes a repeat harmless; a chat that is busy
// is told later, one that takes it never is left.
func (u *UseCase) tellCheck(ctx context.Context, run assistantModel.Run) {
	done := func() {
		if err := u.checks.SetCheckTell(ctx, run.ID, time.Time{}); err != nil {
			log.Warn().Err(err).Msg("Recording that a chat was told of a check failed")
		}
	}
	if u.sessions == nil || !u.now().Before(run.TellUntil) {
		done()
		return
	}
	ctx, cancel := context.WithTimeout(ctx, wakeTimeout)
	defer cancel()
	tasks, err := u.checks.CheckTasks(ctx, run.ID)
	if err != nil {
		log.Warn().Err(err).Msg("Reading the tasks of a check failed")
		return
	}
	var reports []cbrun.Report
	for _, t := range tasks {
		var report cbrun.Report
		if len(t.Report) > 0 && json.Unmarshal(t.Report, &report) == nil && len(reports) < cbrun.MaxReports {
			reports = append(reports, report)
		}
	}
	if len(reports) == 0 {
		done()
		return
	}
	_, subject, err := u.solverClient(ctx, run.Actor)
	if err != nil {
		return
	}
	c, err := u.connection(ctx)
	if err != nil {
		return
	}
	handle, err := u.chatV2(ctx, c.v2, run.Actor, subject, run.SessionID)
	if err != nil {
		if errors.Is(err, assistantModel.ErrAssistantNotFound.Err()) {
			done()
		}
		return
	}
	err = handle.Checked(ctx, run.ID.String(), reports)
	if errors.Is(err, cbchat.ErrAsleep) {
		if err = handle.Wake(ctx); err == nil {
			err = handle.Checked(ctx, run.ID.String(), reports)
		}
	}
	if err == nil {
		done()
		return
	}
	log.Info().Str("code", codeOf(err)).Msg("A chat was not told of a check")
	if !errors.Is(err, cbchat.ErrBusy) && !unreachable(err) {
		done()
	}
}

// sweepChecks finishes what the teardown of a check left: solving runs that were not removed, chats that were not told, labs that
// are still there.
func (u *UseCase) sweepChecks(ctx context.Context) {
	if u.checksReady() != nil {
		return
	}
	ids, err := u.checks.ChecksWithSolvers(ctx, maxLabsSwept)
	if err != nil {
		log.Warn().Err(err).Msg("Listing the solving runs that are left failed")
	}
	for _, id := range ids {
		run, found, getErr := u.runs.Get(ctx, id)
		if getErr != nil || !found {
			continue
		}
		tasks, listErr := u.checks.CheckTasks(ctx, id)
		if listErr != nil {
			continue
		}
		for i := range tasks {
			t := &tasks[i]
			if !t.SolverLeft() {
				continue
			}
			gone := t.SolverEndsAt
			if gone.IsZero() {
				gone = run.CreatedAt.Add(solverForgotten)
			}
			if u.now().After(gone) {
				_ = u.checks.SetCheckSolverRemoved(ctx, id, *t, 0, 0, u.now().UTC()) // the brain removes it itself then
				continue
			}
			u.removeSolver(ctx, run, t)
		}
	}
	runs, err := u.checks.ChecksToTell(ctx, maxLabsSwept)
	if err != nil {
		log.Warn().Err(err).Msg("Listing the chats to tell of a check failed")
	}
	for _, run := range runs {
		u.tellCheck(ctx, run)
	}
	labs, err := u.checks.IdleCheckLabs(ctx, u.now().UTC(), maxLabsSwept)
	if err != nil {
		log.Warn().Err(err).Msg("Listing the labs of ended checks failed")
	}
	for _, lab := range labs {
		if err = u.labs.DestroyDeployTest(ctx, lab.Owner, lab.DeployID); err != nil && !errors.Is(err, exerciseModel.ErrTestDeployNotFound.Err()) {
			log.Warn().Err(err).Msg("Destroying the lab of an ended check failed; trying again")
		}
	}
}
