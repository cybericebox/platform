package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	challengeAttempt "github.com/cybericebox/backend/internal/model/challengeAttempt"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/backend/internal/model/media"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// reviewedFixture is an event with one reviewed question (the answer is text that a person accepts, or that is accepted
// at once) and Blue's captain as an approved participant of a started event.
type reviewedFixture struct {
	*standFixture
	uc        *event.EventUseCase
	captainID uuid.UUID
	question  uuid.UUID
}

func newReviewedFixture(t *testing.T, acceptAutomatically bool) *reviewedFixture {
	t.Helper()
	f := newStandFixture(t)
	ctx := context.Background()
	prev := challengeAttempt.ChallengeRateLimit
	challengeAttempt.ChallengeRateLimit = challengeAttempt.RateLimit{Attempts: 1000, Window: time.Second}
	t.Cleanup(func() { challengeAttempt.ChallengeRateLimit = prev })
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET infrastructure_allowed = false WHERE id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	question := f.attachReviewed(t, acceptAutomatically)
	f.shiftLifecycle(t, -10*time.Minute, 2*time.Hour)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	if err := uc.ReconcileEventStands(ctx); err != nil {
		t.Fatal(err)
	}
	var captainID uuid.UUID
	if err := f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captainID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role)
		VALUES ($1, $2, $3, now(), $4, 0)`, f.eventID, captainID, int16(participantModel.StatusApproved), f.blueID); err != nil {
		t.Fatal(err)
	}
	return &reviewedFixture{standFixture: f, uc: uc, captainID: captainID, question: question}
}

// attachReviewed publishes a one-question exercise whose question is reviewed and puts it on the event board.
func (f *standFixture) attachReviewed(t *testing.T, acceptAutomatically bool) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	now := time.Now()
	exercises := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise("Reviewed task "+uuid.Must(uuid.NewV4()).String()[:8], "desc", []string{"report"}, uuid.Nil, now)
	if err != nil {
		t.Fatal(err)
	}
	if value, err = exercises.Create(ctx, value); err != nil {
		t.Fatal(err)
	}
	variant := exerciseModel.Variant{Index: 0, Tasks: []exerciseModel.Task{{
		ID: uuid.Must(uuid.NewV7()), Name: "Send the report", Description: json.RawMessage(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy,
		Check: exerciseModel.Check{Reviewed: &exerciseModel.ReviewedCheck{AcceptAutomatically: acceptAutomatically, InputHint: "the hash of the recording"}},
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
	snapshot := []byte(`{"name":"Send the report","description":{"blocks":[]}}`)
	challenge, err := f.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: variant.Tasks[0].ID,
		Points: 100, Published: true, Snapshot: snapshot, CreatedAt: now,
	})
	if err != nil {
		t.Fatal(err)
	}
	return challenge.ID
}

func (f *reviewedFixture) submit(answer string) (event.SubmitChallengeResult, error) {
	return f.uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.question, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
}

func (f *reviewedFixture) queue(t *testing.T) []event.SolutionAttemptView {
	t.Helper()
	pending := true
	list, err := f.uc.ListSolutionAttempts(context.Background(), event.ListSolutionAttemptsFilter{EventID: f.eventID, ReviewPending: &pending})
	if err != nil {
		t.Fatal(err)
	}
	return list.Items
}

// seen is the verdict the reviewer looks at now: what a client sends back as the one it saw.
func (f *reviewedFixture) seen(t *testing.T, attempt uuid.UUID) *uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := f.db.Pool.QueryRow(context.Background(), `SELECT decision_id FROM effective_challenge_attempts_all WHERE id = $1`, attempt).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return &id
}

func (f *reviewedFixture) decide(t *testing.T, attempt uuid.UUID, decision challengeAttempt.Decision) {
	t.Helper()
	if _, err := f.uc.DecideSolutionAttempt(context.Background(), f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: decision, Reason: "read it", DecidedBy: f.ownerID, SeenDecisionID: f.seen(t, attempt)}); err != nil {
		t.Fatalf("decide: %v", err)
	}
}

func (f *reviewedFixture) solved(t *testing.T) bool {
	t.Helper()
	return f.count(t, `SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id
		WHERE tc.event_team_id = $1 AND tc.event_challenge_id = $2`, f.blueID, f.question) == 1
}

func TestReviewed_AnAnswerWaitsForAPersonAndHisDecisionCounts(t *testing.T) {
	f := newReviewedFixture(t, false)
	result, err := f.submit("the report is at the usual place")
	if err != nil || result.Correct || result.FirstSolve || !result.Pending {
		t.Fatalf("submit = %+v, %v; want a pending answer, neither wrong nor accepted", result, err)
	}
	if f.solved(t) {
		t.Fatal("an answer that waits is not a solve")
	}
	queue := f.queue(t)
	if len(queue) != 1 || !queue[0].Reviewed || !queue[0].ReviewPending || queue[0].Correct || queue[0].Answer != "the report is at the usual place" || queue[0].ExpectedFlag != "" {
		t.Fatalf("the queue = %+v, want the one answer with no expected value", queue)
	}
	// The board says the answer is being checked, at any detail level.
	if view := f.boardView(t); !view.ReviewPending || view.AttemptsLeft != nil {
		t.Fatalf("board = %+v, want ReviewPending and no attempt limit", view)
	}
	// A new answer replaces the one that waits (a wrong upload is mended by sending the right one): both stay in the
	// history, only the newest waits for a person.
	first := queue[0].ID
	if result, err = f.submit("the right file"); err != nil || !result.Pending {
		t.Fatalf("a second answer = %+v, %v, want it accepted as pending", result, err)
	}
	if n := f.count(t, `SELECT count(*) FROM challenge_attempts WHERE event_team_id = $1 AND reviewed`, f.blueID); n != 2 {
		t.Fatalf("stored reviewed attempts = %d, want 2 (the history is kept)", n)
	}
	if queue = f.queue(t); len(queue) != 1 || queue[0].ID == first || queue[0].Answer != "the right file" {
		t.Fatalf("the queue = %+v, want only the newest answer", queue)
	}

	f.decide(t, queue[0].ID, challengeAttempt.DecisionAccepted)
	if !f.solved(t) {
		t.Fatal("the accepted answer must solve the question")
	}
	// The solve counts from the moment the answer was sent, not from the moment it was checked.
	if n := f.count(t, `SELECT count(*) FROM team_challenge_solves s, challenge_attempts a
		WHERE a.id = $1 AND s.team_challenge_id = a.team_challenge_id AND s.solved_at = a.received_at AND s.solved_at < now() - interval '10 milliseconds'`, queue[0].ID); n != 1 {
		t.Fatalf("the solve must carry the time the answer was sent (count %d)", n)
	}
	if left := f.queue(t); len(left) != 0 {
		t.Fatalf("the queue after the decision = %+v, want empty", left)
	}
	all, err := f.uc.ListSolutionAttempts(context.Background(), event.ListSolutionAttemptsFilter{EventID: f.eventID, ChallengeID: &f.question})
	if err != nil || len(all.Items) != 2 || !all.Items[0].Correct || all.Items[0].ReviewPending || !all.Items[0].Reviewed || all.Items[1].ReviewPending {
		t.Fatalf("the journal = %+v, %v", all.Items, err)
	}
}

func TestReviewed_ARejectedAnswerCanBeSentAgainAndTheAttemptLimitDoesNotApply(t *testing.T) {
	f := newReviewedFixture(t, false)
	if _, err := f.db.Pool.Exec(context.Background(), `UPDATE event_configs SET max_flag_attempts = 1 WHERE event_id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	for round := 1; round <= 3; round++ {
		result, err := f.submit("try " + string(rune('0'+round)))
		if err != nil || !result.Pending {
			t.Fatalf("round %d: submit = %+v, %v; a reviewed answer is not limited by the wrong-answer limit", round, result, err)
		}
		if view := f.boardView(t); !view.ReviewPending || view.ReviewReturnReason != nil {
			t.Fatalf("round %d: a new answer waits and clears the reason, got %v / %v", round, view.ReviewPending, view.ReviewReturnReason)
		}
		queue := f.queue(t)
		if len(queue) != 1 {
			t.Fatalf("round %d: the queue = %+v", round, queue)
		}
		f.decide(t, queue[0].ID, challengeAttempt.DecisionRejected)
		if len(f.queue(t)) != 0 {
			t.Fatalf("round %d: a rejected answer leaves the queue", round)
		}
		// The team reads why it was returned, and sending a new answer clears the words (checked in the next round).
		if view := f.boardView(t); view.ReviewPending || view.ReviewReturnReason == nil || *view.ReviewReturnReason != "read it" {
			t.Fatalf("round %d: board = pending %v, reason %v; want the answer returned with its reason", round, view.ReviewPending, view.ReviewReturnReason)
		}
	}
	if f.solved(t) {
		t.Fatal("rejected answers solve nothing")
	}
	// Neither the board shows a limit for it: nobody can use up attempts on a question a person decides.
	if view := f.boardView(t); view.MaxAttempts != nil || view.AttemptsLeft != nil || view.AttemptsUsed != nil {
		t.Fatalf("board limit = %v/%v/%v, want none for a reviewed question", view.MaxAttempts, view.AttemptsLeft, view.AttemptsUsed)
	}
	// A verdict can be taken back: the answer waits again.
	list, err := f.uc.ListSolutionAttempts(context.Background(), event.ListSolutionAttemptsFilter{EventID: f.eventID})
	if err != nil || len(list.Items) != 3 {
		t.Fatalf("journal = %+v, %v", list.Items, err)
	}
	f.decide(t, list.Items[0].ID, challengeAttempt.DecisionAutomatic)
	if queue := f.queue(t); len(queue) != 1 || queue[0].ID != list.Items[0].ID {
		t.Fatalf("after taking the verdict back the queue = %+v", queue)
	}
}

func TestReviewed_AcceptedAtOnceSolvesAndStaysOutOfTheQueue(t *testing.T) {
	f := newReviewedFixture(t, true)
	result, err := f.submit("sha256:0123")
	if err != nil || !result.Correct || !result.FirstSolve || result.Pending {
		t.Fatalf("submit = %+v, %v; want a solve", result, err)
	}
	if !f.solved(t) || len(f.queue(t)) != 0 {
		t.Fatal("an answer accepted at once solves the question and needs no review")
	}
	// A person may still reject it.
	all, err := f.uc.ListSolutionAttempts(context.Background(), event.ListSolutionAttemptsFilter{EventID: f.eventID, ChallengeID: &f.question})
	if err != nil || len(all.Items) != 1 || !all.Items[0].Reviewed || all.Items[0].ReviewPending || !all.Items[0].AutomaticCorrect {
		t.Fatalf("journal = %+v, %v", all.Items, err)
	}
	f.decide(t, all.Items[0].ID, challengeAttempt.DecisionRejected)
	if f.solved(t) {
		t.Fatal("a rejected answer no longer solves the question")
	}
}

func TestReviewed_OrdinaryQuestionsAreUnchanged(t *testing.T) {
	f := newReviewedFixture(t, false)
	// The flag question of the same event still compares exactly and is never in the queue.
	result, err := f.uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.staticChallenge, event.SubmitChallengeInput{Answer: "ICE{wrong}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	if err != nil || result.Correct || result.Pending {
		t.Fatalf("a wrong flag = %+v, %v", result, err)
	}
	result, err = f.uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.staticChallenge, event.SubmitChallengeInput{Answer: "ICE{x}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	if err != nil || !result.Correct || result.Pending {
		t.Fatalf("the flag = %+v, %v", result, err)
	}
	if len(f.queue(t)) != 0 {
		t.Fatal("flag answers are not reviewed")
	}
}

func (f *reviewedFixture) boardView(t *testing.T) event.OwnChallengeView {
	t.Helper()
	views, err := f.uc.ListOwnChallenges(context.Background(), f.eventID, f.captainID)
	if err != nil {
		t.Fatal(err)
	}
	for _, view := range views {
		if view.EventChallengeID == f.question {
			return view
		}
	}
	t.Fatal("the question is not on the board")
	return event.OwnChallengeView{}
}

func TestReviewed_TheCoverOfTheBigTaskIsServedForTheTasksOfTheBoardOnly(t *testing.T) {
	f := newReviewedFixture(t, false)
	ctx := context.Background()
	cover := uuid.Must(uuid.NewV7())
	if _, err := f.db.Pool.Exec(ctx, `INSERT INTO file_blobs (content_hash, size_bytes, ref_count, created_at) VALUES ('cover-hash', 4, 1, now())`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Pool.Exec(ctx, `INSERT INTO files (id, name, content_type, size_bytes, content_hash, created_at) VALUES ($1, 'cover.png', 'image/png', 4, 'cover-hash', now())`, cover); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Pool.Exec(ctx, `UPDATE exercise_versions SET narrative = jsonb_build_object('cover', $2::text)
		WHERE id = (SELECT ee.exercise_version_id FROM event_exercises ee JOIN event_challenges ec ON ec.event_exercise_id = ee.id WHERE ec.id = $1)`, f.question, cover.String()); err != nil {
		t.Fatal(err)
	}
	if view := f.boardView(t); view.CoverFileID == nil || *view.CoverFileID != cover {
		t.Fatalf("board cover = %v, want %s", view.CoverFileID, cover)
	}
	// The cover passes the board check (the test use case has no media storage, which is what it then reports); any
	// other file, and anybody outside the team, does not pass.
	if _, _, err := f.uc.StreamOwnChallengeAttachment(ctx, f.eventID, f.captainID, f.question, cover); !errors.Is(err, mediaModel.ErrMediaStorageNotConfigured.Err()) {
		t.Fatalf("the cover = %v, want it to pass the board check", err)
	}
	if _, _, err := f.uc.StreamOwnChallengeAttachment(ctx, f.eventID, f.captainID, f.question, uuid.Must(uuid.NewV7())); !errors.Is(err, mediaModel.ErrFileNotFound.Err()) {
		t.Fatalf("another file = %v, want not found", err)
	}
	if _, _, err := f.uc.StreamOwnChallengeAttachment(ctx, f.eventID, uuid.Must(uuid.NewV7()), f.question, cover); err == nil {
		t.Fatal("a stranger must not get the cover")
	}
}

func TestReviewed_TwoReviewersCannotDecideTheSameAnswerAtOnce(t *testing.T) {
	f := newReviewedFixture(t, false)
	if _, err := f.submit("the report"); err != nil {
		t.Fatal(err)
	}
	attempt := f.queue(t)[0].ID
	second := f.captainID // any other account
	// Both looked at the answer with no verdict; the first one rejects it.
	f.decide(t, attempt, challengeAttempt.DecisionRejected)
	_, err := f.uc.DecideSolutionAttempt(context.Background(), f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, Reason: "ok", DecidedBy: second})
	if !errors.Is(err, challengeAttempt.ErrAttemptAlreadyDecided.Err()) {
		t.Fatalf("the second verdict = %v, want ErrAttemptAlreadyDecided", err)
	}
	var withContext interface{ PublicContext() map[string]any }
	if !errors.As(err, &withContext) || withContext.PublicContext()["decided_by"] != f.ownerID {
		t.Fatalf("the refusal must name who decided: %v", err)
	}
	if f.solved(t) {
		t.Fatal("a refused verdict changes nothing")
	}
	// Having read the verdict, he can decide again, saying which one he saw.
	if _, err = f.uc.DecideSolutionAttempt(context.Background(), f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, Reason: "ok", DecidedBy: second, SeenDecisionID: f.seen(t, attempt)}); err != nil || !f.solved(t) {
		t.Fatalf("a decision that saw the latest verdict = %v, solved %v", err, f.solved(t))
	}
}

func TestReviewed_AnAnnulledAnswerSaysNothingToTheTeam(t *testing.T) {
	f := newReviewedFixture(t, false)
	if _, err := f.submit("the report"); err != nil {
		t.Fatal(err)
	}
	f.decide(t, f.queue(t)[0].ID, challengeAttempt.DecisionAccepted)
	if !f.solved(t) {
		t.Fatal("accepted")
	}
	// The organizers annul the solve for their own reason: the team is not told it.
	if _, err := f.uc.AnnulSolve(context.Background(), f.eventID, f.blueID, f.question, "suspicion of shared answers", f.ownerID); err != nil {
		t.Fatal(err)
	}
	if view := f.boardView(t); view.ReviewPending || view.ReviewReturnReason != nil {
		t.Fatalf("board after an annulment = pending %v, reason %v; want neither", view.ReviewPending, view.ReviewReturnReason)
	}
	// A real return does carry the words.
	if _, err := f.submit("another report"); err != nil {
		t.Fatal(err)
	}
	f.decide(t, f.queue(t)[0].ID, challengeAttempt.DecisionRejected)
	if view := f.boardView(t); view.ReviewReturnReason == nil || *view.ReviewReturnReason != "read it" {
		t.Fatalf("board after a return = %v, want the reviewer's words", view.ReviewReturnReason)
	}
}

func TestReviewed_AcceptingNeedsNoReasonAndTheReviewerSeesTheQuestion(t *testing.T) {
	f := newReviewedFixture(t, false)
	ctx := context.Background()
	if _, err := f.submit("the report"); err != nil {
		t.Fatal(err)
	}
	attempt := f.queue(t)[0]
	if attempt.QuestionText == "" || attempt.BigTaskName == "" || !strings.HasPrefix(attempt.BigTaskName, "Reviewed task") {
		t.Fatalf("the reviewer sees the question and the big task: %q / %q", attempt.QuestionText, attempt.BigTaskName)
	}
	// Returning needs a reason, accepting does not.
	if _, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attempt.ID, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionRejected, DecidedBy: f.ownerID, SeenDecisionID: f.seen(t, attempt.ID)}); !errors.Is(err, challengeAttempt.ErrDecisionReasonRequired.Err()) {
		t.Fatalf("a return without a reason = %v, want ErrDecisionReasonRequired", err)
	}
	view, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attempt.ID, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, DecidedBy: f.ownerID, SeenDecisionID: f.seen(t, attempt.ID)})
	if err != nil || view.Reason != "" {
		t.Fatalf("accepting without a reason = %+v, %v", view, err)
	}
	if !f.solved(t) {
		t.Fatal("the answer is accepted")
	}
	if f.count(t, `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'attempts.decided' AND reason = ''`, f.eventID) != 1 {
		t.Fatal("the log keeps an accepted answer without a reason")
	}
	all, err := f.uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID, ChallengeID: &f.question})
	if err != nil || len(all.Items) != 1 || all.Items[0].DecisionReason == nil || *all.Items[0].DecisionReason != "" {
		t.Fatalf("the journal of answers shows no reason: %+v, %v", all.Items, err)
	}
}

func TestReviewed_TheRefusalOfASecondReviewerNamesTheFirst(t *testing.T) {
	f := newReviewedFixture(t, false)
	ctx := context.Background()
	if _, err := f.submit("the report"); err != nil {
		t.Fatal(err)
	}
	attempt := f.queue(t)[0].ID
	f.decide(t, attempt, challengeAttempt.DecisionRejected)
	_, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, Reason: "ok", DecidedBy: f.captainID})
	var withContext interface{ PublicContext() map[string]any }
	if !errors.As(err, &withContext) {
		t.Fatalf("refusal = %v", err)
	}
	var first string
	if err = f.db.Pool.QueryRow(ctx, `SELECT btrim(concat_ws(' ', first_name, last_name)) FROM users WHERE id = $1`, f.ownerID).Scan(&first); err != nil {
		t.Fatal(err)
	}
	if got := withContext.PublicContext()["decided_by_name"]; got != first {
		t.Fatalf("decided_by_name = %v, want %q", got, first)
	}
}
