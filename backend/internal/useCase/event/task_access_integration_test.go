package event_test

import (
	"context"
	"errors"
	"strings"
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
	if _, err := f.uc.SetEventPageGate(context.Background(), f.eventID, page, blocks, reconfirm, nil, nil, nil, f.ownerID); err != nil {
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
	_, err := f.uc.UnlockHint(context.Background(), f.eventID, f.captainID, f.staticChallenge, uuid.Must(uuid.NewV7()), nil)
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
	for _, refused := range []string{"nonsense", "challenge.submit", "lab.access"} {
		_, err := f.uc.SetEventPageGate(ctx, f.eventID, page, []string{refused}, false, nil, nil, nil, f.ownerID)
		require.True(t, errors.Is(err, eventContentModel.ErrPageInvalid.Err()), "%s: %v", refused, err)
	}
	_, err := f.uc.SetEventPageGate(ctx, f.eventID, uuid.Must(uuid.NewV7()), []string{"challenge.view"}, false, nil, nil, nil, f.ownerID)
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
	f.gate(t, page, false, "challenge.view")
	require.True(t, read(&f.captainID))
	require.False(t, read(nil), "a guest has nothing to confirm")
	require.False(t, read(&f.ownerID), "staff have nothing to confirm")
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.False(t, read(&f.captainID))
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"), "a repeat is harmless")
	f.gate(t, page, true, "challenge.view")
	require.True(t, read(&f.captainID), "a new version asks again")
}

// The organizer's changes of a page gate and a waiver are in the journal (who is the actor); a person's own confirmation is not.
func TestPageGateChangesAreJournaled(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	f.gate(t, page, false, "challenge.view")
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
	journal, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{Actions: []string{"settings.updated"}}, uuid.Nil, 50)
	require.NoError(t, err)
	require.NotEmpty(t, journal.Items)
	require.Contains(t, string(journal.Items[0].After), "board_view")
}

// The text of the button is the organiser's own: cleaned, journalled, shown to the person who is asked, and changing it
// asks nobody again.
func TestPageGateAgreeText(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	set := func(text *string) (event.PageGateView, error) {
		return f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"challenge.view"}, false, text, nil, nil, f.ownerID)
	}
	seen := func() event.PublicEventPageView {
		view, err := f.uc.GetPublicEventPage(ctx, f.eventID, "rules", event.ContentAccess{UserID: &f.captainID})
		require.NoError(t, err)
		return view
	}

	view, err := set(nil)
	require.NoError(t, err)
	require.Empty(t, view.AgreeText, "empty: the site's default")

	text := "  Приймаю правила  "
	view, err = set(&text)
	require.NoError(t, err)
	require.Equal(t, "Приймаю правила", view.AgreeText)
	require.Equal(t, "Приймаю правила", seen().AgreeText)

	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	other := "Погоджуюся"
	view, err = set(&other)
	require.NoError(t, err)
	require.Equal(t, int32(1), view.Version)
	require.False(t, seen().AwaitsConfirmation, "a new text asks nobody again")

	view, err = set(nil)
	require.NoError(t, err)
	require.Equal(t, other, view.AgreeText, "not sent: unchanged")

	for _, bad := range []string{strings.Repeat("я", 41), "one\ntwo", "a\u202eb"} {
		_, err = set(&bad)
		require.True(t, errors.Is(err, eventContentModel.ErrPageButtonTextInvalid.Err()), "%q: %v", bad, err)
	}
	var after string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT after ->> 'agree_text' FROM event_journal WHERE event_id = $1 AND action = 'pages.gate_updated' ORDER BY at DESC, id DESC LIMIT 1`, f.eventID).Scan(&after))
	require.Equal(t, other, after)

	empty := ""
	view, err = set(&empty)
	require.NoError(t, err)
	require.Empty(t, view.AgreeText)
}

func TestPageGateAgreeAlign(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	set := func(align *string) (event.PageGateView, error) {
		return f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"challenge.view"}, false, nil, align, nil, f.ownerID)
	}
	view, err := set(nil)
	require.NoError(t, err)
	require.Equal(t, "left", view.AgreeAlign)

	center := "center"
	view, err = set(&center)
	require.NoError(t, err)
	require.Equal(t, "center", view.AgreeAlign)
	seen, err := f.uc.GetPublicEventPage(ctx, f.eventID, "rules", event.ContentAccess{UserID: &f.captainID})
	require.NoError(t, err)
	require.Equal(t, "center", seen.AgreeAlign)
	view, err = set(nil)
	require.NoError(t, err)
	require.Equal(t, "center", view.AgreeAlign, "not sent: unchanged")

	bad := "middle"
	_, err = set(&bad)
	require.Error(t, err)
	var after string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT after ->> 'agree_align' FROM event_journal WHERE event_id = $1 AND action = 'pages.gate_updated' ORDER BY at DESC, id DESC LIMIT 1`, f.eventID).Scan(&after))
	require.Equal(t, "center", after)

	empty := ""
	view, err = set(&empty)
	require.NoError(t, err)
	require.Equal(t, "left", view.AgreeAlign)
}

// Once agreed the button stays with its own text, the page says when, and the page is listed; asking again takes it away.
func TestAgreedPageKeepsItsButton(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	text := "Правила прийнято"
	view, err := f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"challenge.view"}, false, nil, nil, &text, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, text, view.AgreedText)

	read := func() event.PublicEventPageView {
		got, err := f.uc.GetPublicEventPage(ctx, f.eventID, "rules", event.ContentAccess{UserID: &f.captainID})
		require.NoError(t, err)
		return got
	}
	require.True(t, read().AwaitsConfirmation)
	require.Nil(t, read().AgreedAt)

	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.False(t, read().AwaitsConfirmation)
	require.NotNil(t, read().AgreedAt)
	require.Equal(t, text, read().AgreedText)
	info, err := f.uc.GetApprovedParticipantInfo(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, info.AgreedPages, 1)
	require.Equal(t, "rules", info.AgreedPages[0].Slug)

	_, err = f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"challenge.view"}, true, nil, nil, nil, f.ownerID)
	require.NoError(t, err)
	require.Nil(t, read().AgreedAt)
	require.True(t, read().AwaitsConfirmation)

	long := strings.Repeat("a", 41)
	_, err = f.uc.SetEventPageGate(ctx, f.eventID, page, []string{"challenge.view"}, false, nil, nil, &long, f.ownerID)
	require.ErrorIs(t, err, eventContentModel.ErrPageButtonTextInvalid.Err())
}

// A member of the organisers' hidden team agrees to a page like a participant: the time is kept and shown to them, the
// page blocks nothing for them and they are never counted among those asked.
func TestOrganisersAgreeToAPageWithoutBeingCounted(t *testing.T) {
	f := newFlagAttemptFixture(t)
	page := f.taskAccessPage(t, "rules")
	f.gate(t, page, false, "challenge.view")
	org := f.organiser(t)
	read := func() event.PublicEventPageView {
		got, err := f.uc.GetPublicEventPage(org, f.eventID, "rules", event.ContentAccess{UserID: &f.ownerID})
		require.NoError(t, err)
		return got
	}
	counts := func() (int64, int64) {
		view, err := f.uc.SetEventPageGate(context.Background(), f.eventID, page, []string{"challenge.view"}, false, nil, nil, nil, f.ownerID)
		require.NoError(t, err)
		return view.Total, view.Confirmed
	}
	total, confirmed := counts()

	require.True(t, read().AwaitsConfirmation)
	_, err := f.submitAsOrganiser(org, "ICE{wrong}")
	require.NoError(t, err, "the page blocks nothing for them")

	require.NoError(t, f.uc.ConfirmEventPage(org, f.eventID, f.ownerID, "rules"))
	require.False(t, read().AwaitsConfirmation)
	require.NotNil(t, read().AgreedAt)
	info, err := f.uc.GetApprovedParticipantInfo(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Len(t, info.AgreedPages, 1)

	nowTotal, nowConfirmed := counts()
	require.Equal(t, total, nowTotal)
	require.Equal(t, confirmed, nowConfirmed)
}
