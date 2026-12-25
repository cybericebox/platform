package event_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// mediaFixture is a running event whose first task of the captain's team is a theory with one picture.
type mediaFixture struct {
	*flagAttemptFixture
	picture uuid.UUID
}

func newMediaFixture(t *testing.T) *mediaFixture {
	t.Helper()
	f := &mediaFixture{flagAttemptFixture: newFlagAttemptFixture(t), picture: uuid.Must(uuid.NewV7())}
	f.exec(t, fmt.Sprintf(`UPDATE team_challenges SET snapshot = '{"name":"Theory","kind":"theory","content":[{"type":"image","file_id":"%s"}]}' WHERE event_team_id = '%s' AND event_challenge_id = '%s'`,
		f.picture, f.blueID, f.staticChallenge))
	return f
}

// exec runs a statement written out in full (the fixture's own exec always passes the event).
func (f *mediaFixture) exec(t *testing.T, sql string) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql)
	require.NoError(t, err)
}

// set is the module of the theory task, other the module of the other task of the event.
func (f *mediaFixture) set() string {
	return fmt.Sprintf("(SELECT event_exercise_id FROM event_challenges WHERE id = '%s')", f.staticChallenge)
}

func (f *mediaFixture) other() string {
	return fmt.Sprintf("(SELECT event_exercise_id FROM event_challenges WHERE id = '%s')", f.infraOne)
}

// sameAsBoard asks the narrow check first (it must not lean on what a board read writes) and then the whole board.
func (f *mediaFixture) sameAsBoard(t *testing.T, eventID, userID, challengeID uuid.UUID) (bool, error) {
	t.Helper()
	ctx := context.Background()
	narrow, narrowErr := event.NarrowTaskMedia(ctx, f.uc, eventID, userID, challengeID)
	if errors.Is(narrowErr, mediaModel.ErrFileNotFound.Err()) {
		narrow, narrowErr = nil, nil
	}
	board, boardErr := event.BoardTaskMedia(ctx, f.uc, eventID, userID, challengeID)
	if boardErr != nil {
		require.Error(t, narrowErr, "the board refuses with %v", boardErr)
		require.Equal(t, refusalOf(boardErr), refusalOf(narrowErr), "the same refusal")
		return false, narrowErr
	}
	require.NoError(t, narrowErr)
	require.ElementsMatch(t, board, narrow)
	return len(narrow) > 0, nil
}

// refusalOf is an error without the place it was raised at.
func refusalOf(err error) string {
	_, message, _ := strings.Cut(err.Error(), ") ")
	return message
}

// The media route reads one task, not the board: whatever hides, closes or locks a task on the board does the same here.
func TestNarrowMediaCheckAnswersAsTheBoard(t *testing.T) {
	part := func(opens, closes string) func(*testing.T, *mediaFixture) {
		return func(t *testing.T, f *mediaFixture) {
			id := uuid.Must(uuid.NewV7())
			f.exec(t, fmt.Sprintf(`INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at)
				VALUES ('%s', '%s', 'Final', now() + interval '%s', now() + interval '%s', now(), now())`, id, f.eventID, opens, closes))
			f.exec(t, fmt.Sprintf("UPDATE event_exercises SET stage_id = '%s' WHERE id = %s", id, f.set()))
		}
	}
	sql := func(format string, args func(*mediaFixture) []any) func(*testing.T, *mediaFixture) {
		return func(t *testing.T, f *mediaFixture) { f.exec(t, fmt.Sprintf(format, args(f)...)) }
	}
	set := func(change string) func(*testing.T, *mediaFixture) {
		return sql("UPDATE event_exercises SET "+change+" WHERE id = %s", func(f *mediaFixture) []any { return []any{f.set()} })
	}
	challenge := func(f *mediaFixture) []any { return []any{f.staticChallenge} }
	needsOther := sql("INSERT INTO event_challenge_prerequisites (challenge_id, prerequisite_challenge_id) VALUES ('%s', '%s')",
		func(f *mediaFixture) []any { return []any{f.staticChallenge, f.infraOne} })
	gate := func(block string) func(*testing.T, *mediaFixture) {
		return func(t *testing.T, f *mediaFixture) { f.gate(t, f.taskAccessPage(t, "rules"), false, block) }
	}

	cases := map[string]struct {
		change func(*testing.T, *mediaFixture)
		shown  bool
		// refused: the person is refused as a whole, not only the file.
		refused bool
	}{
		"the running event":    {shown: true},
		"before the start":     {change: func(t *testing.T, f *mediaFixture) { f.shiftLifecycle(t, time.Hour, 2*time.Hour) }, refused: true},
		"after the end":        {change: func(t *testing.T, f *mediaFixture) { f.shiftLifecycle(t, -2*time.Hour, -time.Minute) }, shown: true},
		"a withdrawn event":    {change: sql("UPDATE events SET publish_at = now() - interval '4 days', start_at = now() - interval '3 days', finish_at = now() - interval '2 days', withdraw_at = now() - interval '1 day' WHERE id = '%s'", func(f *mediaFixture) []any { return []any{f.eventID} }), refused: true},
		"a task not published": {change: sql("UPDATE event_challenges SET published = false WHERE id = '%s'", challenge)},
		"a copy not ready":     {change: sql("UPDATE team_challenges SET readiness = 0 WHERE event_challenge_id = '%s'", challenge)},
		"a ready static copy is published by the first read": {change: sql("UPDATE team_challenges SET readiness = 1 WHERE event_challenge_id = '%s'", challenge), shown: true},
		"a removed module":              {change: set("status = 2")},
		"a part not open yet":           {change: part("1 hour", "2 hours")},
		"a part that closed":            {change: part("-2 hours", "-1 hour"), shown: true},
		"a module not chosen to show":   {change: set("open_mode = 4")},
		"a module opened by the button": {change: set("open_mode = 2")},
		"a module opened later":         {change: set("open_mode = 1, open_at = now() + interval '1 hour'")},
		"a module that closed":          {change: set("close_at = now() - interval '1 minute'"), shown: true},
		"a module after another one":    {change: sql("INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id) VALUES ('%s', %s, %s)", func(f *mediaFixture) []any { return []any{f.eventID, f.set(), f.other()} })},
		"a prerequisite not solved":     {change: needsOther},
		"a withdrawn prerequisite": {change: func(t *testing.T, f *mediaFixture) {
			needsOther(t, f)
			f.exec(t, fmt.Sprintf(`INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, withdraw_mode, reason, created_by, created_at)
				VALUES (gen_random_uuid(), '%s', '%s', 2, 1, 'broken', '%s', now())`, f.eventID, f.infraOne, f.ownerID))
		}, shown: true},
		"a withdrawn question": {change: sql(`INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, withdraw_mode, reason, created_by, created_at)
			VALUES (gen_random_uuid(), '%s', '%s', 2, 1, 'broken', '%s', now())`, func(f *mediaFixture) []any { return []any{f.eventID, f.staticChallenge, f.ownerID} }), shown: true},
		"a page that blocks the tasks":   {change: gate("challenge.view")},
		"a page that blocks the answers": {change: gate("challenge.submit"), shown: true},
		"a suspended team":               {change: sql("UPDATE event_teams SET suspended_at = now() WHERE id = '%s'", func(f *mediaFixture) []any { return []any{f.blueID} }), shown: true},
		"an excluded team":               {change: sql("UPDATE event_teams SET excluded_at = now() WHERE id = '%s'", func(f *mediaFixture) []any { return []any{f.blueID} }), shown: true},
		"a team not formed": {change: func(t *testing.T, f *mediaFixture) {
			f.exec(t, fmt.Sprintf("UPDATE events SET join_policy = 1 WHERE id = '%s'", f.eventID))
			f.exec(t, fmt.Sprintf("UPDATE event_teams SET formed_at = NULL WHERE id = '%s'", f.blueID))
		}, refused: true},
		"a participant not approved": {change: sql("UPDATE event_participants SET status = 1, team_id = NULL, team_role = NULL WHERE event_id = '%s'", func(f *mediaFixture) []any { return []any{f.eventID} }), refused: true},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newMediaFixture(t)
			if c.change != nil {
				c.change(t, f)
			}
			shown, err := f.sameAsBoard(t, f.eventID, f.captainID, f.staticChallenge)
			require.Equal(t, c.refused, err != nil, "%v", err)
			require.Equal(t, c.shown, shown)
		})
	}

	t.Run("another event, another person, another task", func(t *testing.T) {
		f := newMediaFixture(t)
		for name, ask := range map[string][3]uuid.UUID{
			"another event":     {uuid.Must(uuid.NewV7()), f.captainID, f.staticChallenge},
			"not a participant": {f.eventID, f.ownerID, f.staticChallenge},
			"another task":      {f.eventID, f.captainID, f.infraOne},
			"an unknown task":   {f.eventID, f.captainID, uuid.Must(uuid.NewV7())},
		} {
			shown, _ := f.sameAsBoard(t, ask[0], ask[1], ask[2])
			require.False(t, shown, name)
		}
	})
}

// queryCounter counts the statements that go to the database.
type queryCounter struct {
	n     atomic.Int64
	names []string
}

func (c *queryCounter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	c.n.Add(1)
	// sqlc writes the name of a query in its first line.
	line, _, _ := strings.Cut(data.SQL, "\n")
	c.names = append(c.names, strings.TrimPrefix(line, "-- name: "))
	return ctx
}

func (c *queryCounter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

// A film is asked for in many ranges: each costs far fewer statements than reading the board did.
func TestNarrowMediaCheckReadsLessThanTheBoard(t *testing.T) {
	f := newMediaFixture(t)
	ctx := context.Background()
	counter := &queryCounter{}
	config := f.db.Pool.Config()
	config.ConnConfig.Tracer = counter
	pool, err := pgxpool.NewWithConfig(ctx, config)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	uc := event.NewEventUseCase(event.Dependencies{Repo: postgres.New(pool), UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now)})
	count := func(read func() ([]uuid.UUID, error)) int64 {
		counter.n.Store(0)
		counter.names = nil
		media, err := read()
		require.NoError(t, err)
		require.Equal(t, []uuid.UUID{f.picture}, media)
		t.Log(counter.names)
		return counter.n.Load()
	}
	board := count(func() ([]uuid.UUID, error) {
		return event.BoardTaskMedia(ctx, uc, f.eventID, f.captainID, f.staticChallenge)
	})
	narrow := count(func() ([]uuid.UUID, error) {
		return event.NarrowTaskMedia(ctx, uc, f.eventID, f.captainID, f.staticChallenge)
	})
	t.Logf("statements per media request: the board %d, the narrow check %d", board, narrow)
	require.Less(t, narrow, board)
	require.LessOrEqual(t, narrow, int64(12), "the check stays narrow")
}
