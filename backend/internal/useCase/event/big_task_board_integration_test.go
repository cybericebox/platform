package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// setPlace sets the place of the fixture's big task in the event.
func (f *flagAttemptFixture) setPlace(t *testing.T, mode int16, openAt, closeAt, openedAt *time.Time) {
	t.Helper()
	if _, err := f.db.Pool.Exec(context.Background(), `UPDATE event_exercises SET open_mode = $2, open_at = $3, close_at = $4, opened_at = $5
		WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge, mode, openAt, closeAt, openedAt); err != nil {
		t.Fatal(err)
	}
}

// otherBigTask adds a second big task: a copy of the first one with its question and the team's copy of it.
func (f *flagAttemptFixture) otherBigTask(t *testing.T, order int32) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	exercise, challenge, teamChallenge := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_exercises
		SELECT (jsonb_populate_record(NULL::event_exercises, to_jsonb(e) || jsonb_build_object('id', $2::text, 'sort_order', $3::int, 'revision', e.revision + 1, 'status', 1))).*
		FROM event_exercises e WHERE e.id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge, exercise.String(), order)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_challenges
		SELECT (jsonb_populate_record(NULL::event_challenges, to_jsonb(c) || jsonb_build_object('id', $2::text, 'event_exercise_id', $3::text))).*
		FROM event_challenges c WHERE c.id = $1`, f.staticChallenge, challenge.String(), exercise.String())
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO team_challenges
		SELECT (jsonb_populate_record(NULL::team_challenges, to_jsonb(tc) || jsonb_build_object('id', $3::text, 'event_challenge_id', $2::text))).*
		FROM team_challenges tc WHERE tc.event_challenge_id = $1 AND tc.event_team_id = $4`, f.staticChallenge, challenge.String(), teamChallenge.String(), f.blueID)
	require.NoError(t, err)
	return exercise
}

func (f *flagAttemptFixture) mainBigTask(t *testing.T) event.BigTaskView {
	t.Helper()
	board := f.board(t)
	require.NotEmpty(t, board.BigTasks)
	var exerciseID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&exerciseID))
	for _, task := range board.BigTasks {
		if task.ID == exerciseID {
			return task
		}
	}
	t.Fatal("the big task is not on the board")
	return event.BigTaskView{}
}

// requireShut checks a closed big task gives nothing of itself away: no question, no story, no number, no answer.
func (f *flagAttemptFixture) requireShut(t *testing.T, task event.BigTaskView) {
	t.Helper()
	for _, challenge := range f.board(t).Challenges {
		require.NotEqual(t, task.ID, challenge.EventExerciseID, "a closed big task lists no question")
	}
	require.Nil(t, task.Story)
	require.Nil(t, task.Total, "no count of questions")
	require.Nil(t, task.Solved)
	require.Nil(t, task.CoverURL)
	_, err := f.submit("ICE{x}")
	require.Error(t, err)
	require.Error(t, f.hint(t))
	_, err = f.uc.GetOwnChallengeRuntime(context.Background(), f.eventID, f.captainID, f.staticChallenge)
	require.Error(t, err)
}

func TestBigTaskBoard_NotOpenYetByTime(t *testing.T) {
	f := newFlagAttemptFixture(t)
	opens := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	closes := opens.Add(time.Hour)
	f.setPlace(t, 1, &opens, &closes, nil)
	task := f.mainBigTask(t)
	require.Equal(t, "closed", task.State)
	require.Equal(t, "time", task.Reason)
	require.NotNil(t, task.OpensAt)
	require.True(t, task.OpensAt.Equal(opens))
	require.NotNil(t, task.ClosesAt)
	require.Empty(t, task.After)
	f.requireShut(t, task)
}

func TestBigTaskBoard_WaitsForTheButton(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.setPlace(t, 2, nil, nil, nil)
	task := f.mainBigTask(t)
	require.Equal(t, "closed", task.State)
	require.Equal(t, "button", task.Reason)
	require.Nil(t, task.OpensAt, "a button has no time")
	f.requireShut(t, task)

	// the moment of the press is the clock of the database, as the button takes it (Go's clock may be ahead of it)
	var now time.Time
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT now()`).Scan(&now))
	f.setPlace(t, 2, nil, nil, &now)
	task = f.mainBigTask(t)
	require.Equal(t, "open", task.State)
	require.Empty(t, task.Reason)
	require.NotNil(t, task.Total)
	require.Len(t, f.board(t).Challenges, 1)
}

func TestBigTaskBoard_WaitsForAnotherBigTask(t *testing.T) {
	f := newFlagAttemptFixture(t)
	other := f.otherBigTask(t, 0)
	var exerciseID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&exerciseID))
	_, err := f.db.Pool.Exec(context.Background(), `INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id) VALUES ($1, $2, $3)`, f.eventID, exerciseID, other)
	require.NoError(t, err)
	task := f.mainBigTask(t)
	require.Equal(t, "closed", task.State)
	require.Equal(t, "dependency", task.Reason)
	require.Len(t, task.After, 1)
	require.Equal(t, other, task.After[0].ID)
	f.requireShut(t, task)
}

func TestBigTaskBoard_OverKeepsTheTextAndClosesTheRest(t *testing.T) {
	f := newFlagAttemptFixture(t)
	opens := time.Now().Add(-2 * time.Hour).UTC()
	closes := time.Now().Add(-time.Hour).UTC()
	f.setPlace(t, 1, &opens, &closes, nil)
	task := f.mainBigTask(t)
	require.Equal(t, "over", task.State)
	require.NotNil(t, task.Total, "what the task was stays readable")
	require.Len(t, f.board(t).Challenges, 1)
	_, err := f.submit("ICE{x}")
	require.Error(t, err, "no answers after the closing")
	require.Error(t, f.hint(t))
	_, err = f.uc.GetOwnChallengeRuntime(context.Background(), f.eventID, f.captainID, f.staticChallenge)
	require.Error(t, err, "no machines after the closing")
}

func TestBigTaskBoard_FollowsTheOrderOfTheEvent(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.setPlace(t, 0, nil, nil, nil)
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE event_exercises SET sort_order = 5 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	first := f.otherBigTask(t, 1)
	tasks := f.board(t).BigTasks
	require.Len(t, tasks, 2)
	require.Equal(t, first, tasks[0].ID)
	require.Less(t, tasks[0].Order, tasks[1].Order)
}

func TestBoardView_DefaultsToTheListAndFollowsTheSetting(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	cfg, err := f.uc.GetEventConfig(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, eventConfigModel.BoardViewList, cfg.BoardView)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_configs SET board_view = 1 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	cfg, err = f.uc.GetEventConfig(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, eventConfigModel.BoardViewTiles, cfg.BoardView)
	info, err := f.uc.GetApprovedParticipantInfo(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Equal(t, eventConfigModel.BoardViewTiles, info.BoardView)
}

// The cover of a big task is part of what a closed big task shows (its name and cover); a big task that is not on the board of
// the team gives none. The route is by big task, because a closed one lists no question to hang the cover on.
func TestBigTaskCover_ClosedTaskShowsItHiddenTaskDoesNot(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	cover := uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(ctx, `UPDATE exercise_versions SET narrative = jsonb_build_object('cover', $2::text)
		WHERE id = (SELECT exercise_version_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1))`, f.staticChallenge, cover.String())
	require.NoError(t, err)
	f.setPlace(t, 2, nil, nil, nil)
	task := f.mainBigTask(t)
	require.Equal(t, "closed", task.State)
	require.NotNil(t, task.CoverURL, "a closed big task shows its cover")
	// No media store in the test: reaching it means the rule let the cover through.
	_, _, err = f.uc.StreamOwnBigTaskCover(ctx, f.eventID, f.captainID, task.ID)
	require.ErrorIs(t, err, mediaModel.ErrMediaStorageNotConfigured.Err())
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET status = 2 WHERE id = $1`, task.ID)
	require.NoError(t, err)
	_, _, err = f.uc.StreamOwnBigTaskCover(ctx, f.eventID, f.captainID, task.ID)
	require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err(), "a big task that is not on the board gives no cover")
}

// The files of a module are given like the files of a task: only while the module is open to the team.
func TestModuleFiles_GivenOnlyWhileTheModuleIsOpen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	fileID := uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(ctx, `UPDATE exercise_versions SET narrative = jsonb_build_object('files', jsonb_build_array(jsonb_build_object('file_id', $2::text, 'name', 'hosts.txt')))
		WHERE id = (SELECT exercise_version_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1))`, f.staticChallenge, fileID.String())
	require.NoError(t, err)
	task := f.mainBigTask(t)
	require.Equal(t, "open", task.State)
	require.Len(t, task.Files, 1)
	require.Equal(t, "hosts.txt", task.Files[0].Name)
	// No media store in the test: reaching it means the rule let the file through.
	_, _, err = f.uc.StreamOwnBigTaskFile(ctx, f.eventID, f.captainID, task.ID, fileID)
	require.ErrorIs(t, err, mediaModel.ErrMediaStorageNotConfigured.Err())
	_, _, err = f.uc.StreamOwnBigTaskFile(ctx, f.eventID, f.captainID, task.ID, uuid.Must(uuid.NewV7()))
	require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err(), "a file the module does not list")

	f.setPlace(t, 2, nil, nil, nil)
	closed := f.mainBigTask(t)
	require.Equal(t, "closed", closed.State)
	require.Empty(t, closed.Files, "a closed module lists no file")
	_, _, err = f.uc.StreamOwnBigTaskFile(ctx, f.eventID, f.captainID, task.ID, fileID)
	require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err())
}

// A big task that never opened is never shown once its time or the event is over, on any path.
func TestBigTaskBoard_NeverOpenedIsNeverShownAfterTheEnd(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		name  string
		shape func(t *testing.T, f *flagAttemptFixture)
	}{
		{"its closing time passed", func(t *testing.T, f *flagAttemptFixture) {
			closes := time.Now().Add(-time.Minute).UTC()
			f.setPlace(t, 2, nil, &closes, nil)
		}},
		{"the event is over", func(t *testing.T, f *flagAttemptFixture) {
			f.setPlace(t, 2, nil, nil, nil)
			f.shiftLifecycle(t, -2*time.Hour, -time.Minute)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			cover := uuid.Must(uuid.NewV7())
			_, err := f.db.Pool.Exec(ctx, `UPDATE exercise_versions SET narrative = jsonb_build_object('cover', $2::text)
				WHERE id = (SELECT exercise_version_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1))`, f.staticChallenge, cover.String())
			require.NoError(t, err)
			var exerciseID uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&exerciseID))
			tc.shape(t, f)
			board := f.board(t)
			require.Empty(t, board.Challenges, "no question")
			for _, task := range board.BigTasks {
				require.NotEqual(t, exerciseID, task.ID, "not even the name of the big task")
			}
			_, err = f.submit("ICE{x}")
			require.Error(t, err)
			require.Error(t, f.hint(t))
			_, err = f.uc.GetOwnChallengeRuntime(ctx, f.eventID, f.captainID, f.staticChallenge)
			require.Error(t, err)
			_, _, err = f.uc.StreamOwnBigTaskCover(ctx, f.eventID, f.captainID, exerciseID)
			require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err(), "and no cover")
			_, _, err = f.uc.StreamOwnChallengeAttachment(ctx, f.eventID, f.captainID, f.staticChallenge, uuid.Must(uuid.NewV7()))
			require.Error(t, err, "and no file")
		})
	}
}

// The cover address is one relative path on the whole platform.
func TestBigTaskBoard_CoverIsARelativePath(t *testing.T) {
	f := newFlagAttemptFixture(t)
	cover := uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE exercise_versions SET narrative = jsonb_build_object('cover', $2::text)
		WHERE id = (SELECT exercise_version_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1))`, f.staticChallenge, cover.String())
	require.NoError(t, err)
	task := f.mainBigTask(t)
	require.NotNil(t, task.CoverURL)
	require.Equal(t, "/api/events/"+f.eventID.String()+"/teams/exercises/"+task.ID.String()+"/cover", *task.CoverURL)
}

// "After" reads the set the board counts: published questions ready for the team. A big task whose questions are not ready
// for the team is not finished; one with nothing published has nothing to finish.
func TestBigTaskFinished_CountsWhatTheBoardCounts(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	finished := func(exercise uuid.UUID) bool {
		var done bool
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_exercise_finished($1, $2)`, f.blueID, exercise).Scan(&done))
		return done
	}
	var exercise uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&exercise))
	require.False(t, finished(exercise), "ready and unsolved")
	_, err := f.db.Pool.Exec(ctx, `UPDATE team_challenges SET readiness = 1 WHERE event_challenge_id = $1 AND event_team_id = $2`, f.staticChallenge, f.blueID)
	require.NoError(t, err)
	require.False(t, finished(exercise), "published questions, none of them ready for the team: not finished")
	_, err = f.db.Pool.Exec(ctx, `UPDATE team_challenges SET readiness = 2 WHERE event_challenge_id = $1 AND event_team_id = $2`, f.staticChallenge, f.blueID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
		SELECT id, now() FROM team_challenges WHERE event_challenge_id = $1 AND event_team_id = $2`, f.staticChallenge, f.blueID)
	require.NoError(t, err)
	require.True(t, finished(exercise), "every ready question solved")
	other := f.otherBigTask(t, 3)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_challenges SET published = false WHERE event_exercise_id = $1`, other)
	require.NoError(t, err)
	require.True(t, finished(other), "nothing published: nothing to finish")
	// A question the team has not got ready does not count either way on the board.
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_challenges SET published = true WHERE event_exercise_id = $1`, other)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE team_challenges SET readiness = 1 WHERE event_challenge_id IN (SELECT id FROM event_challenges WHERE event_exercise_id = $1)`, other)
	require.NoError(t, err)
	require.False(t, finished(other))
}
