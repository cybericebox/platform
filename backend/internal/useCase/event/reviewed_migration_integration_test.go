package event_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	"github.com/jackc/pgx/v5/stdlib"

	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Migration 0298: a stored question that a person reviewed stays readable as a text question that accepts any answer which
// is not blank (catalog, event task and team copy), and an answer that was waiting is an ordinary wrong one.
func TestReviewedQuestionsBecomeTextQuestions(t *testing.T) {
	f := newDecisionFixture(t)
	ctx := context.Background()
	waiting := f.wrong(t)

	sqlDB := stdlib.OpenDBFromPool(f.db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	if err != nil {
		t.Fatal(err)
	}
	m, err := migrate.NewWithDatabaseInstance("file://../../delivery/repository/postgres/migrations", "postgres", driver)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = m.Close() }()
	if err = m.Migrate(297); err != nil {
		t.Fatal(err)
	}

	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := f.db.Pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	// What the previous release stored of a reviewed question.
	run(`UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check}', '{"reviewed":{"input_hint":"the hash"}}')
		WHERE id = (SELECT ee.exercise_version_id FROM event_exercises ee JOIN event_challenges ec ON ec.event_exercise_id = ee.id WHERE ec.id = $1)`, f.question)
	const answer = `'{"type":"text","input_hint":"the hash","reviewed":true,"accept_automatically":false}'`
	run(`UPDATE event_challenges SET task_type = 2, snapshot = jsonb_set(snapshot, '{answer}', `+answer+`) WHERE id = $1`, f.question)
	run(`UPDATE team_challenges SET expected_flag = '', answer_key = NULL, snapshot = jsonb_set(snapshot, '{answer}', `+answer+`) WHERE event_challenge_id = $1`, f.question)
	run(`UPDATE challenge_attempts SET reviewed = true WHERE id = $1`, waiting.ID)

	if err = m.Up(); err != nil {
		t.Fatal(err)
	}
	f.db.Pool.Reset() // the columns changed under the statements already prepared

	var check, snapshot []byte
	var taskType int
	if err = f.db.Pool.QueryRow(ctx, `SELECT v.variants #> '{0,tasks,0,check}', ec.snapshot, ec.task_type FROM event_challenges ec
		JOIN event_exercises ee ON ee.id = ec.event_exercise_id JOIN exercise_versions v ON v.id = ee.exercise_version_id WHERE ec.id = $1`, f.question).Scan(&check, &snapshot, &taskType); err != nil {
		t.Fatal(err)
	}
	var converted exerciseModel.Check
	if err = json.Unmarshal(check, &converted); err != nil {
		t.Fatal(err)
	}
	if converted.Answer == nil || converted.Answer.Type != exerciseModel.AnswerTypeText || converted.Answer.Pattern != `.*\S.*` || converted.Answer.InputHint != "the hash" {
		t.Fatalf("the catalog check = %s", check)
	}
	if got := eventChallengeModel.AnswerOfSnapshot(snapshot); taskType != 1 || got.Type != exerciseModel.AnswerTypeText || got.InputHint != "the hash" {
		t.Fatalf("the event task = %s, type %d", snapshot, taskType)
	}
	if n := f.count(t, `SELECT count(*) FROM team_challenges WHERE snapshot -> 'answer' ? 'reviewed'`); n != 0 {
		t.Fatalf("team copies that still say reviewed = %d", n)
	}
	if n := f.count(t, `SELECT count(*) FROM effective_challenge_attempts WHERE id = $1 AND judged_wrong`, waiting.ID); n != 1 {
		t.Fatal("an answer that was waiting is a wrong answer")
	}
	if result, err := f.submit("any words"); err != nil || !result.Correct {
		t.Fatalf("an answer to the converted question = %+v, %v; want it accepted", result, err)
	}
}
