package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
)

// correctionFixture is a started event with one question whose answer is a flag, Blue and Red each with an approved captain.
type correctionFixture struct {
	*standFixture
	uc       *event.EventUseCase
	blue     uuid.UUID
	red      uuid.UUID
	question uuid.UUID
}

func newCorrectionFixture(t *testing.T) *correctionFixture {
	t.Helper()
	f := newStandFixture(t)
	ctx := context.Background()
	prev := challengeAttempt.ChallengeRateLimit
	challengeAttempt.ChallengeRateLimit = challengeAttempt.RateLimit{Attempts: 1000, Window: time.Second}
	t.Cleanup(func() { challengeAttempt.ChallengeRateLimit = prev })
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET infrastructure_allowed = false WHERE id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	question := f.attachFlagQuestion(t, "ICE{one}")
	f.shiftLifecycle(t, -10*time.Minute, 2*time.Hour)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	if err := uc.ReconcileEventStands(ctx); err != nil {
		t.Fatal(err)
	}
	captain := func(team uuid.UUID) uuid.UUID {
		var id uuid.UUID
		if err := f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, team).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 0)`,
			f.eventID, id, int16(participantModel.StatusApproved), team); err != nil {
			t.Fatal(err)
		}
		return id
	}
	return &correctionFixture{standFixture: f, uc: uc, blue: captain(f.blueID), red: captain(f.redID), question: question}
}

func (f *standFixture) attachFlagQuestion(t *testing.T, flag string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	now := time.Now()
	exercises := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise("Flag task "+uuid.Must(uuid.NewV4()).String()[:8], "desc", []string{"flag"}, uuid.Nil, now)
	if err != nil {
		t.Fatal(err)
	}
	value.AccessLevel, value.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: f.eventID, Valid: true}
	if value, err = exercises.Create(ctx, value); err != nil {
		t.Fatal(err)
	}
	variant := exerciseModel.Variant{Index: 0, Tasks: []exerciseModel.Task{{
		ID: uuid.Must(uuid.NewV7()), Name: "Find the flag", Description: json.RawMessage(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy,
		Check: exerciseModel.FlagCheck(flag),
	}}}
	variant.Topology.Devices = []exerciseModel.Device{}
	draft, err := exercises.ForceUpsertDraft(ctx, value.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, now, uuid.NullUUID{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = exercises.Publish(ctx, value.ID, now); err != nil {
		t.Fatal(err)
	}
	attachment, err := f.db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: uuid.Must(uuid.NewV7()), EventID: f.eventID, ExerciseID: value.ID, ExerciseVersionID: draft.ID,
		VariantMode: 1, FixedVariantIndex: pgtype.Int4{Int32: 0, Valid: true}, Revision: 1, CreatedAt: now,
	})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := []byte(`{"name":"Find the flag","answer":{"type":"flag"}}`)
	challenge, err := f.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: variant.Tasks[0].ID,
		Points: 100, Published: true, Snapshot: snapshot, CreatedAt: now,
	})
	if err != nil {
		t.Fatal(err)
	}
	return challenge.ID
}

func (f *correctionFixture) submit(t *testing.T, user uuid.UUID, answer string) (event.SubmitChallengeResult, error) {
	t.Helper()
	return f.uc.SubmitChallenge(context.Background(), f.eventID, user, f.question, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
}

func (f *correctionFixture) scores(t *testing.T) map[uuid.UUID]event.ScoreboardEntryView {
	t.Helper()
	list, err := f.uc.ListScoreboard(context.Background(), f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	out := map[uuid.UUID]event.ScoreboardEntryView{}
	for _, entry := range list {
		out[entry.TeamID] = entry
	}
	return out
}

func (f *correctionFixture) input(answer string) event.QuestionCorrectionInput {
	return event.QuestionCorrectionInput{EventID: f.eventID, EventChallengeID: f.question, Answer: answer, Reason: "the author wrote the flag in two ways", By: f.ownerID}
}

func TestCorrection_AcceptingAnotherAnswerJudgesEarlierAnswersAgain(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	if r, err := f.submit(t, f.red, "ICE{one}"); err != nil || !r.Correct {
		t.Fatalf("red = %+v, %v", r, err)
	}
	if r, err := f.submit(t, f.blue, "ICE{two}"); err != nil || r.Correct {
		t.Fatalf("blue before the correction = %+v, %v; want wrong", r, err)
	}
	before := f.scores(t)
	if before[f.blueID].Solved != 0 || before[f.redID].Solved != 1 {
		t.Fatalf("scores before = %+v", before)
	}

	// The preview changes nothing and says how the places move.
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	if preview.Fingerprint == "" || preview.AttemptsJudged != 1 || preview.TeamsNewlySolved != 1 || len(preview.Teams) == 0 {
		t.Fatalf("preview = %+v", preview)
	}
	if f.count(t, `SELECT count(*) FROM event_question_corrections`) != 0 || f.count(t, `SELECT count(*) FROM challenge_attempt_decisions`) != 0 {
		t.Fatal("a preview must leave nothing behind")
	}
	if f.scores(t)[f.blueID].Solved != 0 {
		t.Fatal("a preview must not move the scores")
	}

	// A reason is required, and the confirmation needs the preview.
	noReason := f.input("ICE{two}")
	noReason.Reason, noReason.Fingerprint = "  ", preview.Fingerprint
	if _, err = f.uc.AcceptAnswer(ctx, noReason); !errors.Is(err, eventChallengeModel.ErrCorrectionReasonInvalid.Err()) {
		t.Fatalf("no reason = %v", err)
	}
	if _, err = f.uc.AcceptAnswer(ctx, f.input("ICE{two}")); !errors.Is(err, eventChallengeModel.ErrCorrectionChanged.Err()) {
		t.Fatalf("no fingerprint = %v", err)
	}

	confirm := f.input("ICE{two}")
	confirm.Fingerprint = preview.Fingerprint
	done, err := f.uc.AcceptAnswer(ctx, confirm)
	if err != nil {
		t.Fatal(err)
	}
	after := f.scores(t)
	if after[f.blueID].Solved != 1 || after[f.blueID].Points != after[f.redID].Points {
		t.Fatalf("scores after = %+v", after)
	}
	// Blue counts from the moment it SENT the answer, not from the moment the organizer decided.
	if f.count(t, `SELECT count(*) FROM team_challenge_solves s JOIN challenge_attempts a ON a.team_challenge_id = s.team_challenge_id
		WHERE a.event_team_id = $1 AND s.solved_at = a.received_at`, f.blueID) != 1 {
		t.Fatal("the solve must carry the time the answer was sent")
	}
	if f.count(t, `SELECT count(*) FROM challenge_attempt_decisions WHERE correction_id = $1`, done.ID) != 1 {
		t.Fatal("the verdict must point at the correction")
	}
	if f.count(t, `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'question.answer_added' AND object_id = $2 AND reason <> ''`, f.eventID, f.question) != 1 {
		t.Fatal("the correction must be in the log of actions, with its reason")
	}

	// The same answer sent afterwards is accepted too, and the verdict points at the correction as well.
	if r, submitErr := f.submit(t, f.red, "ICE{two}"); submitErr != nil || !r.Correct {
		t.Fatalf("an accepted answer afterwards = %+v, %v", r, submitErr)
	}
	if f.count(t, `SELECT count(*) FROM challenge_attempt_decisions WHERE correction_id = $1`, done.ID) != 2 {
		t.Fatal("an answer sent after the correction is accepted by a verdict of it")
	}
	// Accepting the same answer again does not apply.
	if _, err = f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}")); !errors.Is(err, eventChallengeModel.ErrCorrectionNotApplicable.Err()) {
		t.Fatalf("the same answer again = %v", err)
	}

	// Undo: the same mechanism, appended, with its own preview.
	undoPreview, err := f.uc.PreviewUndoCorrection(ctx, f.input(""), done.ID)
	if err != nil || undoPreview.TeamsUnsolved != 1 {
		t.Fatalf("undo preview = %+v, %v", undoPreview, err)
	}
	undo := f.input("")
	undo.Reason, undo.Fingerprint = "it was meant", undoPreview.Fingerprint
	if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); err != nil {
		t.Fatal(err)
	}
	back := f.scores(t)
	if back[f.blueID].Solved != 0 || back[f.redID].Solved != 1 || back[f.redID].Points != before[f.redID].Points {
		t.Fatalf("scores after the undo = %+v, want what they were", back)
	}
	if f.count(t, `SELECT count(*) FROM event_question_corrections`) != 2 || f.count(t, `SELECT count(*) FROM challenge_attempt_decisions`) != 4 {
		t.Fatal("an undo appends: nothing is deleted")
	}
	if f.count(t, `SELECT count(*) FROM event_journal WHERE action = 'question.correction_undone'`) != 1 {
		t.Fatal("the undo must be in the log of actions")
	}
	list, err := f.uc.ListQuestionCorrections(ctx, f.eventID, &f.question)
	if err != nil || len(list) != 2 || list[0].Standing || list[1].Standing {
		t.Fatalf("the log = %+v, %v; want the correction undone and the undo not standing", list, err)
	}
	if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); !errors.Is(err, eventChallengeModel.ErrCorrectionNotApplicable.Err()) {
		t.Fatalf("undoing twice = %v", err)
	}
}

func TestCorrection_TheConfirmationRefusesWhatChangedSinceThePreview(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	if _, err := f.submit(t, f.blue, "ICE{two}"); err != nil {
		t.Fatal(err)
	}
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	// Another answer of the same kind arrives while the organizer looks.
	if _, err = f.submit(t, f.red, "ICE{two}"); err != nil {
		t.Fatal(err)
	}
	confirm := f.input("ICE{two}")
	confirm.Fingerprint = preview.Fingerprint
	if _, err = f.uc.AcceptAnswer(ctx, confirm); !errors.Is(err, eventChallengeModel.ErrCorrectionChanged.Err()) {
		t.Fatalf("a changed state = %v, want ErrCorrectionChanged", err)
	}
	if f.count(t, `SELECT count(*) FROM event_question_corrections`) != 0 {
		t.Fatal("a refused confirmation changes nothing")
	}
}

func TestCorrection_AWithdrawnQuestionKeepsOrVoidsThePointsAndTakesNoAnswers(t *testing.T) {
	for _, mode := range []eventChallengeModel.WithdrawMode{eventChallengeModel.WithdrawKeep, eventChallengeModel.WithdrawVoid} {
		f := newCorrectionFixture(t)
		ctx := context.Background()
		if r, err := f.submit(t, f.red, "ICE{one}"); err != nil || !r.Correct {
			t.Fatalf("red = %+v, %v", r, err)
		}
		earned := f.scores(t)[f.redID].Points
		if earned == 0 {
			t.Fatal("the solver must have points")
		}
		in := f.input("")
		in.Mode = mode
		preview, err := f.uc.PreviewWithdrawQuestion(ctx, in)
		if err != nil || preview.TeamsInformed != 1 {
			t.Fatalf("mode %d: preview = %+v, %v", mode, preview, err)
		}
		in.Fingerprint = preview.Fingerprint
		done, err := f.uc.WithdrawQuestion(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		want := earned
		if mode == eventChallengeModel.WithdrawVoid {
			want = 0
		}
		if got := f.scores(t)[f.redID].Points; got != want {
			t.Fatalf("mode %d: points after withdrawal = %d, want %d", mode, got, want)
		}
		board, boardErr := f.uc.ListOwnChallenges(ctx, f.eventID, f.red)
		withdrawn := false
		for _, view := range board {
			if view.EventChallengeID == f.question {
				withdrawn = view.Withdrawn
			}
		}
		if boardErr != nil || !withdrawn {
			t.Fatalf("mode %d: the board must say the question is withdrawn: %v", mode, boardErr)
		}
		// A big task counts as finished without the withdrawn question: what opens after it opens for a team that had not solved it.
		var finished bool
		if scanErr := f.db.Pool.QueryRow(ctx, `SELECT event_exercise_finished($1, ec.event_exercise_id) FROM event_challenges ec WHERE ec.id = $2`, f.blueID, f.question).Scan(&finished); scanErr != nil || !finished {
			t.Fatalf("mode %d: the big task of a withdrawn question is finished: %v, %v", mode, finished, scanErr)
		}
		if _, err = f.submit(t, f.blue, "ICE{one}"); !errors.Is(err, eventChallengeModel.ErrQuestionWithdrawn.Err()) {
			t.Fatalf("mode %d: an answer to a withdrawn question = %v", mode, err)
		}
		if _, err = f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}")); !errors.Is(err, eventChallengeModel.ErrCorrectionNotApplicable.Err()) {
			t.Fatalf("mode %d: accepting an answer of a withdrawn question = %v", mode, err)
		}
		// Undoing it brings the question back with the points it had.
		undoPreview, err := f.uc.PreviewUndoCorrection(ctx, f.input(""), done.ID)
		if err != nil {
			t.Fatal(err)
		}
		undo := f.input("")
		undo.Fingerprint = undoPreview.Fingerprint
		if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); err != nil {
			t.Fatal(err)
		}
		if got := f.scores(t)[f.redID].Points; got != earned {
			t.Fatalf("mode %d: points after the undo = %d, want %d", mode, got, earned)
		}
		if r, err := f.submit(t, f.blue, "ICE{one}"); err != nil || !r.Correct {
			t.Fatalf("mode %d: the question takes answers again: %+v, %v", mode, r, err)
		}
	}
}

func TestCorrection_AHintBoughtAfterTheCorrectedAnswerIsRefunded(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_configs SET hint_charge_mode = 1 WHERE event_id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.submit(t, f.blue, "ICE{two}"); err != nil {
		t.Fatal(err)
	}
	// By the old truth Blue had not solved the question when it bought a hint ten minutes later.
	if _, err := f.db.Pool.Exec(ctx, `INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_at, cost)
		SELECT id, gen_random_uuid(), event_id, event_team_id, event_challenge_id, now() + interval '10 minutes', 30
		FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.question); err != nil {
		t.Fatal(err)
	}
	if got := f.scores(t)[f.blueID].Points; got != -30 {
		t.Fatalf("points before = %d, want the price of the hint", got)
	}
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil || preview.HintsRefunded != 1 {
		t.Fatalf("preview = %+v, %v; want one hint refunded", preview, err)
	}
	confirm := f.input("ICE{two}")
	confirm.Fingerprint = preview.Fingerprint
	done, err := f.uc.AcceptAnswer(ctx, confirm)
	if err != nil {
		t.Fatal(err)
	}
	if got := f.scores(t)[f.blueID].Points; got != 100 {
		t.Fatalf("points after = %d, want the reward without the price of the hint", got)
	}
	undoPreview, err := f.uc.PreviewUndoCorrection(ctx, f.input(""), done.ID)
	if err != nil {
		t.Fatal(err)
	}
	undo := f.input("")
	undo.Fingerprint = undoPreview.Fingerprint
	if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); err != nil {
		t.Fatal(err)
	}
	if got := f.scores(t)[f.blueID].Points; got != -30 {
		t.Fatalf("points after the undo = %d, want the price charged again", got)
	}
}

// holdQuestion opens a transaction that holds the question row with the given lock, as a transaction in flight would.
func (f *correctionFixture) holdQuestion(t *testing.T, lock string) pgx.Tx {
	t.Helper()
	tx, err := f.db.Pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	if _, err = tx.Exec(context.Background(), `SELECT id FROM event_challenges WHERE id = $1 FOR `+lock, f.question); err != nil {
		t.Fatal(err)
	}
	return tx
}

// settles reports whether a function returns within the time; it is how a wait on a lock is seen.
func settles(done <-chan struct{}, within time.Duration) bool {
	select {
	case <-done:
		return true
	case <-time.After(within):
		return false
	}
}

func TestCorrection_AnAnswerStartedBeforeAWithdrawalWaitsForItAndIsRefused(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	// A withdrawal is being made: it holds the question.
	withdrawal := f.holdQuestion(t, "NO KEY UPDATE")
	done := make(chan struct{})
	var submitErr error
	go func() {
		defer close(done)
		_, submitErr = f.submit(t, f.blue, "ICE{one}")
	}()
	if settles(done, 400*time.Millisecond) {
		t.Fatal("an answer must wait for the correction that is being made")
	}
	if _, err := withdrawal.Exec(ctx, `INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, withdraw_mode, reason, created_by, created_at)
		VALUES (gen_random_uuid(), $1, $2, 2, 2, 'leaked', $3, now())`, f.eventID, f.question, f.ownerID); err != nil {
		t.Fatal(err)
	}
	if err := withdrawal.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if !settles(done, 5*time.Second) {
		t.Fatal("the answer must go on once the correction is done")
	}
	if !errors.Is(submitErr, eventChallengeModel.ErrQuestionWithdrawn.Err()) {
		t.Fatalf("the answer that waited = %v, want ErrQuestionWithdrawn", submitErr)
	}
	if f.count(t, `SELECT count(*) FROM challenge_attempts WHERE event_team_id = $1`, f.blueID) != 0 {
		t.Fatal("an answer to a withdrawn question is not stored")
	}
}

func TestCorrection_AnAnswerInFlightIsSeenByAnAcceptedAnswerNotLeftWrongForGood(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	// An answer is in flight: it holds the question shared and writes after the preview.
	inFlight := f.holdQuestion(t, "SHARE")
	confirm := f.input("ICE{two}")
	confirm.Fingerprint = preview.Fingerprint
	done := make(chan struct{})
	var confirmErr error
	go func() {
		defer close(done)
		_, confirmErr = f.uc.AcceptAnswer(ctx, confirm)
	}()
	if settles(done, 400*time.Millisecond) {
		t.Fatal("the correction must wait for the answers in flight")
	}
	if _, err = inFlight.Exec(ctx, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
		SELECT gen_random_uuid(), event_id, event_team_id, id, $3, 'ICE{two}', false, now(), now() FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.question, f.blue); err != nil {
		t.Fatal(err)
	}
	if err = inFlight.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if !settles(done, 5*time.Second) {
		t.Fatal("the correction must go on once the answer is stored")
	}
	if !errors.Is(confirmErr, eventChallengeModel.ErrCorrectionChanged.Err()) {
		t.Fatalf("the correction = %v; it must see the answer that arrived and ask the organizer to look again", confirmErr)
	}
	again, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil || again.AttemptsJudged != 1 {
		t.Fatalf("the next preview = %+v, %v; want the answer that was in flight", again, err)
	}
	confirm.Fingerprint = again.Fingerprint
	if _, err = f.uc.AcceptAnswer(ctx, confirm); err != nil || f.scores(t)[f.blueID].Solved != 1 {
		t.Fatalf("the answer that was in flight must count: %v, %+v", err, f.scores(t)[f.blueID])
	}
}

func TestCorrection_AnswersDoNotWaitForOneAnotherOnTheQuestion(t *testing.T) {
	f := newCorrectionFixture(t)
	// One answer is in flight on the question (shared); others go on and finish.
	f.holdQuestion(t, "SHARE")
	done := make(chan struct{})
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		for i := 0; i < 20; i++ {
			user := f.blue
			if i%2 == 1 {
				user = f.red
			}
			wg.Add(1)
			go func() {
				defer wg.Done()
				if _, err := f.submit(t, user, "ICE{wrong}"); err != nil {
					t.Error(err)
				}
			}()
		}
		wg.Wait()
	}()
	if !settles(done, 20*time.Second) {
		t.Fatal("answers must not wait for an answer in flight on the same question")
	}
}

func TestCorrection_TwoOrganizersCorrectingTheSameQuestionAtOnceOnlyOneWins(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	if _, err := f.submit(t, f.blue, "ICE{two}"); err != nil {
		t.Fatal(err)
	}
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	confirm := f.input("ICE{two}")
	confirm.Fingerprint = preview.Fingerprint
	var wg sync.WaitGroup
	results := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, results[i] = f.uc.AcceptAnswer(ctx, confirm)
		}()
	}
	wg.Wait()
	wins := 0
	for _, err := range results {
		switch {
		case err == nil:
			wins++
		case errors.Is(err, eventChallengeModel.ErrCorrectionNotApplicable.Err()), errors.Is(err, eventChallengeModel.ErrCorrectionChanged.Err()):
		default:
			t.Fatalf("the loser = %v, want it told the correction does not apply or changed", err)
		}
	}
	if wins != 1 {
		t.Fatalf("winners = %d (%v), want exactly one", wins, results)
	}
	if f.count(t, `SELECT count(*) FROM event_question_corrections WHERE kind = 1`) != 1 || f.scores(t)[f.blueID].Solved != 1 {
		t.Fatal("one correction stands and the answer counts once")
	}
}

func TestCorrection_AWithdrawnQuestionDoesNotHoldBackWhatWaitsForIt(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	next := f.attachFlagQuestion(t, "ICE{next}")
	if _, err := f.db.Pool.Exec(ctx, `INSERT INTO event_challenge_prerequisites (challenge_id, prerequisite_challenge_id) VALUES ($1, $2)`, next, f.question); err != nil {
		t.Fatal(err)
	}
	if err := f.uc.ReconcileEventStands(ctx); err != nil {
		t.Fatal(err)
	}
	locked := func() bool {
		board, err := f.uc.ListOwnChallenges(ctx, f.eventID, f.blue)
		if err != nil {
			t.Fatal(err)
		}
		for _, view := range board {
			if view.EventChallengeID == next {
				return view.Locked
			}
		}
		t.Fatal("the next question is not on the board")
		return true
	}
	if !locked() {
		t.Fatal("the next question waits for the first")
	}
	in := f.input("")
	in.Mode = eventChallengeModel.WithdrawKeep
	preview, err := f.uc.PreviewWithdrawQuestion(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	in.Fingerprint = preview.Fingerprint
	done, err := f.uc.WithdrawQuestion(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if locked() {
		t.Fatal("a withdrawn question counts as passed for what waits for it")
	}
	if _, err = f.uc.SubmitChallenge(ctx, f.eventID, f.blue, next, event.SubmitChallengeInput{Answer: "ICE{next}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()}); err != nil {
		t.Fatalf("the next question takes an answer: %v", err)
	}
	// Undone, the first question holds the next one again (for a team that has not answered it).
	undoPreview, err := f.uc.PreviewUndoCorrection(ctx, f.input(""), done.ID)
	if err != nil {
		t.Fatal(err)
	}
	undo := f.input("")
	undo.Fingerprint = undoPreview.Fingerprint
	if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); err != nil {
		t.Fatal(err)
	}
	if !locked() {
		t.Fatal("after the undo the next question waits again")
	}
}

type correctionInboxFake struct {
	mu   sync.Mutex
	sent []inboxUseCase.QuestionCorrection
}

func (f *correctionInboxFake) QuestionCorrected(_ context.Context, c inboxUseCase.QuestionCorrection) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, c)
	return nil
}

func TestCorrection_TheTeamsAreToldOnceAndOnlyWhenTheOrganizerAsks(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	inbox := &correctionInboxFake{}
	f.uc.SetCorrectionInbox(inbox)
	if _, err := f.submit(t, f.red, "ICE{one}"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.submit(t, f.blue, "ICE{two}"); err != nil {
		t.Fatal(err)
	}

	// Switched off in the confirmation: nobody is told.
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	quiet := f.input("ICE{two}")
	quiet.Fingerprint = preview.Fingerprint
	done, err := f.uc.AcceptAnswer(ctx, quiet)
	if err != nil || len(inbox.sent) != 0 {
		t.Fatalf("accepted without notice: %v, told %d", err, len(inbox.sent))
	}

	// Undo with the message on: the team whose place moves hears of it, the correction carries its own id, no answer in it.
	undoPreview, err := f.uc.PreviewUndoCorrection(ctx, f.input(""), done.ID)
	if err != nil {
		t.Fatal(err)
	}
	undo := f.input("")
	undo.Fingerprint, undo.Notify = undoPreview.Fingerprint, true
	undone, err := f.uc.UndoCorrection(ctx, undo, done.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(inbox.sent) != 1 || inbox.sent[0].CorrectionID != undone.ID || inbox.sent[0].TaskName != "Find the flag" {
		t.Fatalf("the message = %+v", inbox.sent)
	}
	toldBlue := false
	for _, user := range inbox.sent[0].UserIDs {
		toldBlue = toldBlue || user == f.blue
	}
	if !toldBlue {
		t.Fatalf("the team whose place moved is told: %v", inbox.sent[0].UserIDs)
	}

	// A withdrawal tells the teams that had opened the question.
	in := f.input("")
	in.Mode, in.Notify = eventChallengeModel.WithdrawKeep, true
	wp, err := f.uc.PreviewWithdrawQuestion(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	in.Fingerprint = wp.Fingerprint
	if _, err = f.uc.WithdrawQuestion(ctx, in); err != nil {
		t.Fatal(err)
	}
	if len(inbox.sent) != 2 || len(inbox.sent[1].UserIDs) < 2 {
		t.Fatalf("a withdrawal tells the teams that opened the question: %+v", inbox.sent)
	}
}

func told(sent []inboxUseCase.QuestionCorrection, user uuid.UUID) bool {
	for _, message := range sent {
		for _, id := range message.UserIDs {
			if id == user {
				return true
			}
		}
	}
	return false
}

// A team that only changed places (its own result is the same) is not told, and a second confirmation sends nothing again.
func TestCorrection_OnlyTheTeamsTheCorrectionTouchesAreToldAndOnlyOnce(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	inbox := &correctionInboxFake{}
	f.uc.SetCorrectionInbox(inbox)
	// Blue sent the other spelling first, Red the right one after it: accepting it puts Blue's solve before Red's.
	if _, err := f.submit(t, f.blue, "ICE{two}"); err != nil {
		t.Fatal(err)
	}
	time.Sleep(20 * time.Millisecond)
	if _, err := f.submit(t, f.red, "ICE{one}"); err != nil {
		t.Fatal(err)
	}
	preview, err := f.uc.PreviewAcceptAnswer(ctx, f.input("ICE{two}"))
	if err != nil {
		t.Fatal(err)
	}
	if preview.TeamsInformed != 1 {
		t.Fatalf("teams informed = %d, want 1 (Blue, whose own result changes)", preview.TeamsInformed)
	}
	in := f.input("ICE{two}")
	in.Fingerprint, in.Notify = preview.Fingerprint, true
	if _, err = f.uc.AcceptAnswer(ctx, in); err != nil {
		t.Fatal(err)
	}
	if !told(inbox.sent, f.blue) || told(inbox.sent, f.red) || len(inbox.sent) != 1 {
		t.Fatalf("Blue is told, Red (only its place may move) is not: %+v", inbox.sent)
	}
	if _, err = f.uc.AcceptAnswer(ctx, in); err == nil || len(inbox.sent) != 1 {
		t.Fatalf("a second confirmation: %v, messages %d", err, len(inbox.sent))
	}
}

// A hidden team is not told, and when the big task is closed for the teams nobody is told what it is called.
func TestCorrection_ATeamThatIsHiddenOrCannotSeeTheTaskIsNotTold(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	inbox := &correctionInboxFake{}
	f.uc.SetCorrectionInbox(inbox)
	for _, user := range []uuid.UUID{f.red, f.blue} {
		if _, err := f.submit(t, user, "ICE{one}"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_teams SET hidden = true WHERE id = $1`, f.redID); err != nil {
		t.Fatal(err)
	}
	in := f.input("")
	in.Mode, in.Notify = eventChallengeModel.WithdrawKeep, true
	preview, err := f.uc.PreviewWithdrawQuestion(ctx, in)
	if err != nil || preview.TeamsInformed != 1 {
		t.Fatalf("preview = %+v, %v; want 1 (the hidden team is not counted)", preview, err)
	}
	in.Fingerprint = preview.Fingerprint
	done, err := f.uc.WithdrawQuestion(ctx, in)
	if err != nil || !told(inbox.sent, f.blue) || told(inbox.sent, f.red) {
		t.Fatalf("hidden Red is not told, Blue is: %v, %+v", err, inbox.sent)
	}

	// The big task is closed for the teams (waits for the organizer's button): the undo tells nobody.
	if _, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET open_mode = 2, opened_at = NULL WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.question); err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET hidden = false WHERE id = $1`, f.redID); err != nil {
		t.Fatal(err)
	}
	sent := len(inbox.sent)
	undo := f.input("")
	undoPreview, err := f.uc.PreviewUndoCorrection(ctx, undo, done.ID)
	if err != nil || undoPreview.TeamsInformed != 0 {
		t.Fatalf("undo preview = %+v, %v", undoPreview, err)
	}
	undo.Fingerprint, undo.Notify = undoPreview.Fingerprint, true
	if _, err = f.uc.UndoCorrection(ctx, undo, done.ID); err != nil || len(inbox.sent) != sent {
		t.Fatalf("a team that cannot see the task is not told: %v, %+v", err, inbox.sent[sent:])
	}
}

// Taking a withdrawal back tells the teams that were told of it, once; switched off, it tells nobody.
func TestCorrection_UndoingAWithdrawalTellsTheTeamsThatOpenedTheQuestionOnce(t *testing.T) {
	f := newCorrectionFixture(t)
	ctx := context.Background()
	inbox := &correctionInboxFake{}
	f.uc.SetCorrectionInbox(inbox)
	for _, user := range []uuid.UUID{f.red, f.blue} {
		if _, err := f.submit(t, user, "ICE{one}"); err != nil {
			t.Fatal(err)
		}
	}
	withdraw := func() uuid.UUID {
		in := f.input("")
		in.Mode = eventChallengeModel.WithdrawKeep
		preview, err := f.uc.PreviewWithdrawQuestion(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		in.Fingerprint = preview.Fingerprint
		done, err := f.uc.WithdrawQuestion(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		return done.ID
	}
	undo := func(id uuid.UUID, notify bool) error {
		in := f.input("")
		preview, err := f.uc.PreviewUndoCorrection(ctx, in, id)
		if err != nil {
			return err
		}
		in.Fingerprint, in.Notify = preview.Fingerprint, notify
		_, err = f.uc.UndoCorrection(ctx, in, id)
		return err
	}
	if err := undo(withdraw(), false); err != nil || len(inbox.sent) != 0 {
		t.Fatalf("switched off: %v, told %d", err, len(inbox.sent))
	}
	id := withdraw()
	if err := undo(id, true); err != nil || len(inbox.sent) != 1 || !told(inbox.sent, f.red) || !told(inbox.sent, f.blue) {
		t.Fatalf("both teams that opened the question are told: %v, %+v", err, inbox.sent)
	}
	if err := undo(id, true); err == nil || len(inbox.sent) != 1 {
		t.Fatalf("a second undo: %v, messages %d", err, len(inbox.sent))
	}
}
