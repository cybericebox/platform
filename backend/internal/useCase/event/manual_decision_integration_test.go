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

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// decisionFixture is an event with one text question (the right answer is "right") and Blue's captain as an approved
// participant of a started event.
type decisionFixture struct {
	*standFixture
	uc        *event.EventUseCase
	captainID uuid.UUID
	question  uuid.UUID
}

func newDecisionFixture(t *testing.T) *decisionFixture {
	t.Helper()
	f := newStandFixture(t)
	ctx := context.Background()
	prev := challengeAttempt.ChallengeRateLimit
	challengeAttempt.ChallengeRateLimit = challengeAttempt.RateLimit{Attempts: 1000, Window: time.Second}
	t.Cleanup(func() { challengeAttempt.ChallengeRateLimit = prev })
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET infrastructure_allowed = false WHERE id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	question := f.attachTextQuestion(t)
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
	return &decisionFixture{standFixture: f, uc: uc, captainID: captainID, question: question}
}

// attachTextQuestion publishes a one-question exercise with a text answer and puts it on the event board.
func (f *standFixture) attachTextQuestion(t *testing.T) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	now := time.Now()
	exercises := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise("Text task "+uuid.Must(uuid.NewV4()).String()[:8], "desc", []string{"report"}, uuid.Nil, now)
	if err != nil {
		t.Fatal(err)
	}
	value.AccessLevel, value.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: f.eventID, Valid: true}
	if value, err = exercises.Create(ctx, value); err != nil {
		t.Fatal(err)
	}
	variant := exerciseModel.Variant{Index: 0, Tasks: []exerciseModel.Task{{
		ID: uuid.Must(uuid.NewV7()), Name: "Send the report", Description: json.RawMessage(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy,
		Check: exerciseModel.TextCheck("right"),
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

func (f *decisionFixture) submit(answer string) (event.SubmitChallengeResult, error) {
	return f.uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.question, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
}

// wrong sends a wrong answer and returns its attempt.
func (f *decisionFixture) wrong(t *testing.T) event.SolutionAttemptView {
	t.Helper()
	if result, err := f.submit("the report"); err != nil || result.Correct {
		t.Fatalf("submit = %+v, %v; want a wrong answer", result, err)
	}
	return f.journal(t)[0]
}

// journal is the answers of the question, the newest first.
func (f *decisionFixture) journal(t *testing.T) []event.SolutionAttemptView {
	t.Helper()
	list, err := f.uc.ListSolutionAttempts(context.Background(), event.ListSolutionAttemptsFilter{EventID: f.eventID, ChallengeID: &f.question})
	if err != nil {
		t.Fatal(err)
	}
	return list.Items
}

// seen is the verdict the reviewer looks at now: what a client sends back as the one it saw.
func (f *decisionFixture) seen(t *testing.T, attempt uuid.UUID) *uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := f.db.Pool.QueryRow(context.Background(), `SELECT decision_id FROM effective_challenge_attempts WHERE id = $1`, attempt).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return &id
}

func (f *decisionFixture) decide(t *testing.T, attempt uuid.UUID, decision challengeAttempt.Decision) {
	t.Helper()
	if _, err := f.uc.DecideSolutionAttempt(context.Background(), f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: decision, Reason: "read it", DecidedBy: f.ownerID, SeenDecisionID: f.seen(t, attempt)}); err != nil {
		t.Fatalf("decide: %v", err)
	}
}

func (f *decisionFixture) solved(t *testing.T) bool {
	t.Helper()
	return f.count(t, `SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id
		WHERE tc.event_team_id = $1 AND tc.event_challenge_id = $2`, f.blueID, f.question) == 1
}

// A text may be long; a flag stays short. The limit follows the kind of the question.
func TestDecision_AnswerLengthFollowsTheKindOfTheQuestion(t *testing.T) {
	f := newDecisionFixture(t)
	long := strings.Repeat("a", challengeAttempt.MaxAnswerBytes+1)
	if result, err := f.submit(long); err != nil || result.Correct {
		t.Fatalf("a text over the flag limit = %+v, %v; want it taken", result, err)
	}
	if _, err := f.submit(strings.Repeat("a", challengeAttempt.MaxTextAnswerBytes+1)); !errors.Is(err, challengeAttempt.ErrAnswerTooLong.Err()) {
		t.Fatalf("a text over the text limit: err = %v, want ErrAnswerTooLong", err)
	}
	_, err := f.uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.staticChallenge, event.SubmitChallengeInput{Answer: long, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	if !errors.Is(err, challengeAttempt.ErrAnswerTooLong.Err()) {
		t.Fatalf("a flag over the flag limit: err = %v, want ErrAnswerTooLong", err)
	}
	if got := f.boardView(t).Snapshot; eventChallengeModel.AnswerMaxBytes(got) != challengeAttempt.MaxTextAnswerBytes {
		t.Fatal("the board question does not show the text limit")
	}
}

func (f *decisionFixture) boardView(t *testing.T) event.OwnChallengeView {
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

func TestDecision_TwoOrganizersCannotDecideTheSameAnswerAtOnce(t *testing.T) {
	f := newDecisionFixture(t)
	attempt := f.wrong(t).ID
	second := f.captainID // any other account
	// Both looked at the answer with no verdict; the first one rejects it.
	f.decide(t, attempt, challengeAttempt.DecisionRejected)
	_, err := f.uc.DecideSolutionAttempt(context.Background(), f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, Reason: "ok", DecidedBy: second, SeenDecisionID: &uuid.Nil})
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

func TestDecision_AcceptingNeedsNoReason(t *testing.T) {
	f := newDecisionFixture(t)
	ctx := context.Background()
	attempt := f.wrong(t)
	// Rejecting needs a reason, accepting does not.
	if _, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attempt.ID, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionRejected, DecidedBy: f.ownerID, SeenDecisionID: f.seen(t, attempt.ID)}); !errors.Is(err, challengeAttempt.ErrDecisionReasonRequired.Err()) {
		t.Fatalf("a rejection without a reason = %v, want ErrDecisionReasonRequired", err)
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

func TestDecision_TheRefusalOfASecondOrganizerNamesTheFirst(t *testing.T) {
	f := newDecisionFixture(t)
	ctx := context.Background()
	attempt := f.wrong(t).ID
	f.decide(t, attempt, challengeAttempt.DecisionRejected)
	_, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attempt, event.DecideSolutionAttemptInput{Decision: challengeAttempt.DecisionAccepted, Reason: "ok", DecidedBy: f.captainID, SeenDecisionID: &uuid.Nil})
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
