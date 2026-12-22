package event_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// TestFairPlayMeasureTheScanOnABigEvent is a measurement, not a check: it fills one event with 200 teams, 60 tasks and 300 000
// attempts and times the two queries of the fair play pass with their plans. It runs only with FAIRPLAY_MEASURE=1.
func TestFairPlayMeasureTheScanOnABigEvent(t *testing.T) {
	if os.Getenv("FAIRPLAY_MEASURE") != "1" {
		t.Skip("set FAIRPLAY_MEASURE=1 to run the measurement")
	}
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err, sql)
	}
	start := time.Now()
	// 200 teams, each with its own captain account
	exec(`INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', 'm' || g || '@measure.test'))).*
		FROM users u, generate_series(1, 200) g WHERE u.id = (SELECT captain_id FROM event_teams WHERE id = $1)`, f.blueID)
	exec(`CREATE TEMP TABLE measure_users AS SELECT id, row_number() OVER () AS n FROM users WHERE email LIKE 'm%@measure.test'`)
	exec(`INSERT INTO event_teams SELECT (jsonb_populate_record(NULL::event_teams, to_jsonb(t) || jsonb_build_object('id', gen_random_uuid(), 'name', 'Team ' || mu.n,
		'captain_id', mu.id, 'join_code', 'measure-code-' || mu.n, 'admitted_manually', true))).*
		FROM event_teams t, measure_users mu WHERE t.id = $1`, f.blueID)
	// 60 tasks: clones of the static one
	exec(`INSERT INTO event_challenges SELECT (jsonb_populate_record(NULL::event_challenges, to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'task_id', gen_random_uuid(), 'order_index', 100 + g))).*
		FROM event_challenges c, generate_series(1, 59) g WHERE c.id = $1`, f.staticChallenge)
	// every team opens every task, with a flag of its own
	exec(`INSERT INTO team_challenges SELECT (jsonb_populate_record(NULL::team_challenges, to_jsonb(x) || jsonb_build_object('id', gen_random_uuid(), 'event_team_id', t.id,
		'event_challenge_id', c.id, 'expected_flag', 'ICE{' || md5(random()::text || t.id::text || c.id::text) || '}'))).*
		FROM (SELECT * FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2 LIMIT 1) x,
		     event_teams t, event_challenges c
		WHERE t.name LIKE 'Team %' AND c.event_exercise_id = (SELECT event_exercise_id FROM event_challenges WHERE id = $3)`, f.blueID, f.staticChallenge, f.staticChallenge)
	// 300 000 attempts: mostly wrong, a few values repeated by several teams
	exec(`INSERT INTO challenge_attempts SELECT (jsonb_populate_record(NULL::challenge_attempts, to_jsonb(a) || jsonb_build_object('id', gen_random_uuid(), 'event_team_id', tc.event_team_id,
		'team_challenge_id', tc.id, 'user_id', (SELECT captain_id FROM event_teams WHERE id = tc.event_team_id), 'answer',
		CASE WHEN g % 50 = 0 THEN 'ICE{common-decoy-' || (g % 7) || '}' ELSE 'ICE{' || md5(random()::text) || '}' END,
		'received_at', now() - (random() * interval '2 hours'), 'idempotency_key', gen_random_uuid()))).*
		FROM (SELECT * FROM challenge_attempts WHERE event_team_id = $1 LIMIT 1) a,
		     (SELECT id, event_team_id, row_number() OVER () AS rn FROM team_challenges WHERE event_id = $2) tc,
		     generate_series(1, 25) g
		WHERE tc.rn <= 12000`, f.blueID, f.eventID)
	exec("ANALYZE")
	t.Logf("seeded in %s", time.Since(start).Round(time.Millisecond))
	var teams, challenges, tcs, attempts int
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT (SELECT count(*) FROM event_teams WHERE event_id=$1), (SELECT count(*) FROM event_challenges c JOIN event_exercises e ON e.id = c.event_exercise_id WHERE e.event_id=$1), (SELECT count(*) FROM team_challenges WHERE event_id=$1), (SELECT count(*) FROM challenge_attempts WHERE event_id=$1)", f.eventID).Scan(&teams, &challenges, &tcs, &attempts))
	t.Logf("teams=%d challenges=%d team_challenges=%d attempts=%d", teams, challenges, tcs, attempts)

	begin := time.Now()
	hits, err := f.db.Queries.ListFairPlayForeignFlagHits(ctx, f.eventID)
	require.NoError(t, err)
	t.Logf("foreign flag query: %s, %d rows", time.Since(begin).Round(time.Millisecond), len(hits))
	begin = time.Now()
	wrong, err := f.db.Queries.ListFairPlaySharedWrongAnswers(ctx, f.eventID)
	require.NoError(t, err)
	t.Logf("shared wrong query: %s, %d rows", time.Since(begin).Round(time.Millisecond), len(wrong))
	begin = time.Now()
	f.scan(t)
	t.Logf("a whole pass: %s", time.Since(begin).Round(time.Millisecond))

	plan := func(name, sql string) {
		rows, err := f.db.Pool.Query(ctx, "EXPLAIN (ANALYZE, BUFFERS) "+sql, f.eventID)
		require.NoError(t, err)
		defer rows.Close()
		var b strings.Builder
		for rows.Next() {
			var line string
			require.NoError(t, rows.Scan(&line))
			b.WriteString(line + "\n")
		}
		t.Logf("%s\n%s", name, b.String())
	}
	plan("foreign flag plan", "SELECT a.id FROM effective_challenge_attempts a JOIN team_challenges owner ON owner.event_id = a.event_id AND owner.expected_flag = btrim(a.answer) AND owner.event_team_id <> a.event_team_id WHERE a.event_id = $1")
	plan("shared wrong plan (inner part)", "SELECT a.event_team_id, tc.event_challenge_id, left(lower(btrim(a.answer)), 200), min(a.received_at) FROM effective_challenge_attempts a JOIN team_challenges tc ON tc.id = a.team_challenge_id WHERE a.event_id = $1 AND NOT a.effective_correct GROUP BY 1, 2, 3")
}
