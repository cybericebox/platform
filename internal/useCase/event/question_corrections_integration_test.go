package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	challengeAttempt "github.com/cybericebox/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/useCase/event"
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
