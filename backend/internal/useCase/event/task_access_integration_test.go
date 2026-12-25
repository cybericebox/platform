package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// taskAccessPage publishes a page of the event for the gate to hang on.
func (f *flagAttemptFixture) taskAccessPage(t *testing.T, slug string) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	if _, err := f.db.Pool.Exec(context.Background(), `INSERT INTO event_pages (id, event_id, slug, title, document, created_at, updated_at, published_at)
		VALUES ($1, $2, $3, $4, '{"blocks":[]}'::jsonb, now(), now(), now())`, id, f.eventID, slug, "Rules"); err != nil {
		t.Fatal(err)
	}
	return id
}

func (f *flagAttemptFixture) gate(t *testing.T, page uuid.UUID, reconfirm bool, blocks ...string) {
	t.Helper()
	if _, err := f.uc.SetEventPageGate(context.Background(), f.eventID, page, blocks, reconfirm, f.ownerID); err != nil {
		t.Fatal(err)
	}
}

func (f *flagAttemptFixture) board(t *testing.T) event.OwnBoardView {
	t.Helper()
	board, err := f.uc.ListOwnBoard(context.Background(), f.eventID, f.captainID)
	if err != nil {
		t.Fatalf("board: %v", err)
	}
	return board
}

func (f *flagAttemptFixture) hint(t *testing.T) error {
	t.Helper()
	_, err := f.uc.UnlockHint(context.Background(), f.eventID, f.captainID, f.staticChallenge, uuid.Must(uuid.NewV7()))
	return err
}

// A page that blocks the tasks keeps them from the board, the files and the answers until the person confirms it; a
// confirmation is the person's own, and a waiver of an organizer keeps who, when and why.
func TestPageGateBlocksTasksUntilConfirmed(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	require.Len(t, f.board(t).Challenges, 1, "without a gate the board is open")

	f.gate(t, page, false, "challenge.view")
	board := f.board(t)
	require.Empty(t, board.Challenges, "the tasks stay closed while a page blocks them")
	require.Len(t, board.Blocking, 1)
	require.Equal(t, event.BlockingPage, board.Blocking[0].Kind)
	require.Equal(t, "rules", board.Blocking[0].Slug)
	require.Equal(t, []string{"challenge.view"}, board.Blocking[0].Blocks)
	_, err := f.submit("ICE{x}")
	require.True(t, errors.Is(err, participantModel.ErrEventFormRequired.Err()), "an answer waits for the confirmation: %v", err)
	require.True(t, errors.Is(f.hint(t), participantModel.ErrEventFormRequired.Err()))
	_, err = f.uc.GetOwnChallengeLabStatus(ctx, f.eventID, f.captainID, f.staticChallenge)
	require.True(t, errors.Is(err, participantModel.ErrEventFormRequired.Err()), "machines wait too: %v", err)

	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"), "a repeat is harmless")
	board = f.board(t)
	require.Len(t, board.Challenges, 1)
	require.Empty(t, board.Blocking)
	result, err := f.submit("ICE{wrong}")
	require.NoError(t, err)
	require.False(t, result.Correct)

	// A new version asks everybody again; the confirmed version and time stay on record until then.
	f.gate(t, page, true, "challenge.view")
	require.Empty(t, f.board(t).Challenges)
	view, err := f.uc.GetEventPageGate(ctx, f.eventID, page)
	require.NoError(t, err)
	require.Equal(t, int32(2), view.Version)
	require.Zero(t, view.Confirmed, "nobody confirmed the new version yet")

	// Nobody confirms for another person: an organizer waives, with a reason.
	require.Error(t, f.uc.WaiveEventPage(ctx, f.eventID, page, f.captainID, f.ownerID, "  "), "a waiver needs a reason")
	require.NoError(t, f.uc.WaiveEventPage(ctx, f.eventID, page, f.captainID, f.ownerID, "confirmed on paper at the desk"))
	require.Len(t, f.board(t).Challenges, 1)
	var by uuid.UUID
	var reason string
	var version int32
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT waived_by, waive_reason, waived_version FROM event_page_confirmations WHERE page_id = $1 AND user_id = $2`, page, f.captainID).Scan(&by, &reason, &version))
	require.Equal(t, f.ownerID, by)
	require.Equal(t, "confirmed on paper at the desk", reason)
	require.Equal(t, int32(2), version)

	// Switching the gate off opens everything again.
	f.gate(t, page, false)
	require.Empty(t, f.board(t).Blocking)
}

func TestPageGateForAnswersKeepsReadingOpen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	page := f.taskAccessPage(t, "briefing")
	f.gate(t, page, false, "challenge.submit")
	board := f.board(t)
	require.Len(t, board.Challenges, 1, "the text is readable while only the answers wait")
	require.Len(t, board.Blocking, 1)
	_, err := f.submit("ICE{x}")
	require.True(t, errors.Is(err, participantModel.ErrEventFormRequired.Err()), "%v", err)
	require.True(t, errors.Is(f.hint(t), participantModel.ErrEventFormRequired.Err()), "hints are answers' business")
	require.NoError(t, f.uc.ConfirmEventPage(context.Background(), f.eventID, f.captainID, "briefing"))
	_, err = f.submit("ICE{x}")
	require.NoError(t, err)
}

func TestPageGateForMachinesLeavesTasksAndAnswersOpen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	page := f.taskAccessPage(t, "safety")
	f.gate(t, page, false, "lab.access")
	require.Len(t, f.board(t).Challenges, 1)
	_, err := f.submit("ICE{x}")
	require.NoError(t, err)
	_, err = f.uc.GetOwnChallengeLabStatus(context.Background(), f.eventID, f.captainID, f.staticChallenge)
	require.True(t, errors.Is(err, participantModel.ErrEventFormRequired.Err()), "lab.access is enforced now: %v", err)
}

// An unpublished page never blocks, and only the person's own confirmation counts: a stranger cannot confirm.
func TestPageGateIgnoresAnUnpublishedPageAndAStranger(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "draft-rules")
	f.gate(t, page, false, "challenge.view")
	require.Empty(t, f.board(t).Challenges)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_pages SET published_at = NULL WHERE id = $1`, page); err != nil {
		t.Fatal(err)
	}
	require.Len(t, f.board(t).Challenges, 1, "a page the organizer unpublished blocks nothing")
	require.Error(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "draft-rules"), "an unpublished page cannot be confirmed")
	require.Error(t, f.uc.ConfirmEventPage(ctx, f.eventID, uuid.Must(uuid.NewV7()), "draft-rules"))
	_, err := f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"nonsense"}, false, f.ownerID)
	require.True(t, errors.Is(err, eventContentModel.ErrPageInvalid.Err()), "%v", err)
	_, err = f.uc.SetEventPageGate(ctx, f.eventID, uuid.Must(uuid.NewV7()), []string{"challenge.view"}, false, f.ownerID)
	require.True(t, errors.Is(err, eventContentModel.ErrPageNotFound.Err()), "%v", err)
}

// A team whose captain has not confirmed the roster gets no tasks, answers or hints, as it never got labs.
func TestTeamThatIsNotFormedGetsNoTasks(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET join_policy = 1 WHERE id = $1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_teams SET formed_at = NULL WHERE id = $1`, f.blueID); err != nil {
		t.Fatal(err)
	}
	_, err := f.uc.ListOwnBoard(ctx, f.eventID, f.captainID)
	require.True(t, errors.Is(err, eventTeamModel.ErrEventTeamNotFormed.Err()), "%v", err)
	_, err = f.submit("ICE{x}")
	require.True(t, errors.Is(err, eventTeamModel.ErrEventTeamNotFormed.Err()), "%v", err)
	require.True(t, errors.Is(f.hint(t), eventTeamModel.ErrEventTeamNotFormed.Err()))
}

// After the event the board is readable, answers are refused, and the machines are not reachable any more.
func TestTaskAccessFollowsTheWindowOfTheEvent(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.shiftLifecycle(t, -2*time.Hour, -time.Minute)
	board := f.board(t)
	require.Len(t, board.Challenges, 1, "a finished event keeps its board readable")
	_, err := f.submit("ICE{x}")
	require.True(t, errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()), "%v", err)
	status, err := f.uc.GetOwnChallengeRuntime(ctx, f.eventID, f.captainID, f.staticChallenge)
	require.NoError(t, err)
	require.Equal(t, event.StandStateClosed, status.State)
	require.Empty(t, status.Status.Access)

	f.shiftLifecycle(t, time.Hour, 3*time.Hour)
	_, err = f.uc.ListOwnBoard(ctx, f.eventID, f.captainID)
	require.True(t, errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()), "before the start the board is closed: %v", err)
	_, err = f.uc.GetOwnChallengeRuntime(ctx, f.eventID, f.captainID, f.staticChallenge)
	require.True(t, errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()), "and so are the machines: %v", err)
}

// A removed set no longer takes answers (the old answer path never looked at it; the board and the lab did).
func TestTaskOfARemovedSetTakesNoAnswers(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET status = 2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge); err != nil {
		t.Fatal(err)
	}
	_, err := f.submit("ICE{x}")
	require.Error(t, err)
	require.Empty(t, f.board(t).Challenges)
}

// The page tells the person whether it still waits for their confirmation: personal, false for a guest and for staff.
func TestPublicPageSaysWhetherItAwaitsConfirmation(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_pages SET visibility = $2 WHERE id = $1`, page, int16(eventContentModel.PageVisibilityPublic)); err != nil {
		t.Fatal(err)
	}
	read := func(user *uuid.UUID) bool {
		view, err := f.uc.GetPublicEventPage(ctx, f.eventID, "rules", event.ContentAccess{UserID: user})
		require.NoError(t, err)
		return view.AwaitsConfirmation
	}
	require.False(t, read(&f.captainID), "a page that blocks nothing waits for nobody")
	f.gate(t, page, false, "challenge.submit")
	require.True(t, read(&f.captainID))
	require.False(t, read(nil), "a guest has nothing to confirm")
	require.False(t, read(&f.ownerID), "staff have nothing to confirm")
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.False(t, read(&f.captainID))
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"), "a repeat is harmless")
	f.gate(t, page, true, "challenge.submit")
	require.True(t, read(&f.captainID), "a new version asks again")
}

// The organizer's changes of a page gate and a waiver are in the journal (who is the actor); a person's own confirmation is not.
func TestPageGateChangesAreJournaled(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	f.gate(t, page, false, "challenge.submit")
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.NoError(t, f.uc.WaiveEventPage(ctx, f.eventID, page, f.captainID, f.ownerID, "read it aloud"))
	journal, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{ObjectID: page}, uuid.Nil, 50)
	require.NoError(t, err)
	actions := map[string]int{}
	for _, item := range journal.Items {
		actions[item.Action]++
		require.Equal(t, f.ownerID, item.ActorID)
	}
	require.Equal(t, map[string]int{"pages.gate_updated": 1, "pages.confirmation_waived": 1}, actions, "the confirmation of a person is not written")
}

// The way the board is drawn is part of the settings and is in the journal like them.
func TestBoardViewChangeIsJournaled(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	cfg, err := f.uc.GetEventConfig(ctx, f.eventID)
	require.NoError(t, err)
	tiles := eventConfigModel.BoardViewTiles
	view, err := f.uc.UpdateEventConfig(ctx, f.eventID, event.UpdateConfigInput{
		Registration: cfg.Registration, ScoreboardVisibility: cfg.ScoreboardVisibility, ParticipantsVisibility: cfg.ParticipantsVisibility,
		MaxTeamSize: cfg.MaxTeamSize, MinTeamSize: cfg.MinTeamSize, MaxTeams: cfg.MaxTeams, Participation: cfg.Participation, BoardView: &tiles,
	}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, tiles, view.BoardView)
	journal, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{Action: "settings.updated"}, uuid.Nil, 50)
	require.NoError(t, err)
	require.NotEmpty(t, journal.Items)
	require.Contains(t, string(journal.Items[0].After), "board_view")
}
