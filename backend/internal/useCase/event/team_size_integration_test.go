package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/internal/useCase/notification/startupdefaults"
)

// sizeFixture is a team event that has not started, with a team of three (Red), a team of two and a team of one (Blue).
type sizeFixture struct{ *flagAttemptFixture }

func newSizeFixture(t *testing.T) *sizeFixture {
	t.Helper()
	f := &sizeFixture{newFlagAttemptFixture(t)}
	f.shiftLifecycle(t, time.Hour, 3*time.Hour)
	f.exec(t, "UPDATE event_configs SET participation = 1, max_team_size = 5, min_team_size = 1 WHERE event_id = $1", f.eventID)
	f.exec(t, "UPDATE event_teams SET member_count = 3, admitted_manually = false, admission_locked = false, individual = false WHERE id = $1", f.redID)
	f.exec(t, "UPDATE event_teams SET member_count = 1, admitted_manually = false, admission_locked = false, individual = false WHERE id = $1", f.blueID)
	f.exec(t, "UPDATE event_teams SET member_count = 2, admitted_manually = false, admission_locked = false, individual = false WHERE id = $1", f.smallID)
	return f
}

func (f *sizeFixture) exec(t *testing.T, query string, args ...any) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), query, args...)
	require.NoError(t, err)
}

func (f *sizeFixture) input(t *testing.T, minimum, maximum int32, confirmed *int32) event.UpdateConfigInput {
	t.Helper()
	view, err := f.uc.GetEventConfig(context.Background(), f.eventID)
	require.NoError(t, err)
	return event.UpdateConfigInput{Participation: view.Participation, Registration: view.Registration,
		ScoreboardVisibility: view.ScoreboardVisibility, ParticipantsVisibility: view.ParticipantsVisibility,
		PreviewDescription: view.PreviewDescription, PreviewPicture: view.PreviewPicture,
		MaxTeams: view.MaxTeams, MaxTeamSize: maximum, MinTeamSize: &minimum, ConfirmedTeamsLosing: confirmed}
}

func (f *sizeFixture) save(t *testing.T, minimum, maximum int32, confirmed *int32) error {
	t.Helper()
	_, err := f.uc.UpdateEventConfig(context.Background(), f.eventID, f.input(t, minimum, maximum, confirmed), f.ownerID)
	return err
}

func (f *sizeFixture) admitted(t *testing.T, teamID uuid.UUID) bool {
	t.Helper()
	ok, err := eventTeamRepo.New(f.db.Queries).Admitted(context.Background(), f.eventID, teamID)
	require.NoError(t, err)
	return ok
}

func asked(t *testing.T, err error) map[string]any {
	t.Helper()
	require.ErrorIs(t, err, eventConfigModel.ErrTeamSizeDropsTeams.Err())
	var refusal interface{ PublicContext() map[string]any }
	require.True(t, errors.As(err, &refusal))
	return refusal.PublicContext()
}

func TestTeamSize_ChangesAfterPublicationAndTeamsFollowTheLimits(t *testing.T) {
	f := newSizeFixture(t)

	// No team affected: saved without a question.
	require.NoError(t, f.save(t, 1, 4, nil))

	question := asked(t, f.save(t, 1, 2, nil))
	require.Equal(t, 1, question["Teams"])
	require.Equal(t, 1, question["Over"])
	require.Equal(t, 0, question["Under"])
	require.True(t, f.admitted(t, f.redID), "a refused change writes nothing")

	other := int32(2)
	asked(t, f.save(t, 1, 2, &other))
	one := int32(1)
	require.NoError(t, f.save(t, 1, 2, &one))
	require.False(t, f.admitted(t, f.redID), "a team above the maximum is not ready")
	var members int32
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT member_count FROM event_teams WHERE id = $1", f.redID).Scan(&members))
	require.Equal(t, int32(3), members, "nobody is removed")

	// Back within the limits the team is ready again by itself.
	require.NoError(t, f.save(t, 1, 5, nil))
	require.True(t, f.admitted(t, f.redID))

	question = asked(t, f.save(t, 2, 5, nil))
	require.Equal(t, 1, question["Under"])
	require.NoError(t, f.save(t, 2, 5, &one))
	require.False(t, f.admitted(t, f.blueID))
}

// member adds an approved participant to Blue, with the account of it.
func (f *sizeFixture) member(t *testing.T) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	f.exec(t, "INSERT INTO users (id, email, first_name, last_name, status, created_at) SELECT $1, $2, 'M', 'N', status, now() FROM users WHERE id = $3", id, id.String()+"@test.test", f.captainID)
	f.exec(t, "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) SELECT event_id, $1, status, now(), team_id, 1 FROM event_participants WHERE event_id = $2 AND user_id = $3", id, f.eventID, f.captainID)
	f.exec(t, "UPDATE event_teams SET member_count = member_count + 1 WHERE id = $1", f.blueID)
	return id
}

// A confirmed team that stops fitting is open again for its captain until the start, and confirmed again by itself
// as soon as it fits.
func TestTeamSize_AFormedTeamThatNoLongerFitsIsOpenAgain(t *testing.T) {
	f := newSizeFixture(t)
	ctx := context.Background()
	f.exec(t, "UPDATE event_teams SET member_count = 1, formed_at = now() WHERE id = $1", f.blueID)
	first, second := f.member(t), f.member(t)
	formed := func() bool {
		t.Helper()
		view, err := f.uc.GetOwnTeam(ctx, f.eventID, f.captainID)
		require.NoError(t, err)
		return view.Formed
	}

	// It fits: closed as before.
	require.True(t, formed())
	require.Error(t, f.uc.KickTeamMember(ctx, f.eventID, f.captainID, first))
	require.ErrorIs(t, f.uc.RenameTeam(ctx, f.eventID, f.blueID, f.captainID, "Other name"), eventTeamModel.ErrEventTeamFormed.Err())

	two := int32(2) // Blue and Red
	require.NoError(t, f.save(t, 1, 2, &two))
	require.False(t, formed())
	require.NoError(t, f.uc.RenameTeam(ctx, f.eventID, f.blueID, f.captainID, "Other name"))
	require.NoError(t, f.uc.KickTeamMember(ctx, f.eventID, f.captainID, first))
	// Back within the limits by its own change: confirmed again, and the person taken out stays in the event.
	require.True(t, formed())
	require.Error(t, f.uc.KickTeamMember(ctx, f.eventID, f.captainID, second))
	var status int16
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT status FROM event_participants WHERE event_id = $1 AND user_id = $2", f.eventID, first).Scan(&status))
	require.Equal(t, int16(participantModel.StatusApproved), status)

	// Limits returned by the organiser: it is as before, too.
	require.NoError(t, f.save(t, 1, 5, nil))
	require.True(t, formed())
}

// The start closes the open team: what was allowed a moment ago is refused after it.
func TestTeamSize_TheStartClosesAnOpenTeam(t *testing.T) {
	f := newSizeFixture(t)
	ctx := context.Background()
	f.exec(t, "UPDATE event_teams SET member_count = 1, formed_at = now() WHERE id = $1", f.blueID)
	first := f.member(t)
	f.exec(t, "UPDATE event_configs SET max_team_size = 1 WHERE event_id = $1", f.eventID)

	tx, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, "SELECT id FROM events WHERE id = $1 FOR UPDATE", f.eventID)
	require.NoError(t, err)
	done := make(chan error, 1)
	go func() { done <- f.uc.KickTeamMember(ctx, f.eventID, f.captainID, first) }()
	select {
	case err = <-done:
		t.Fatalf("the roster change must wait for the lock, got %v", err)
	case <-time.After(500 * time.Millisecond):
	}
	_, err = tx.Exec(ctx, "UPDATE events SET publish_at = now() - interval '2 hours', start_at = now() - interval '1 minute' WHERE id = $1", f.eventID)
	require.NoError(t, err)
	require.NoError(t, tx.Commit(ctx))
	select {
	case err = <-done:
		require.Error(t, err)
	case <-time.After(10 * time.Second):
		t.Fatal("the roster change did not finish")
	}
}

// notices are the messages to captains waiting in the outbox: the captain and the organiser's own words.
func (f *sizeFixture) notices(t *testing.T) (captains []uuid.UUID, texts []string) {
	t.Helper()
	rows, err := f.db.Pool.Query(context.Background(), "SELECT (payload->>'subject_user_id')::uuid, COALESCE(payload->>'custom_text', '') FROM signal_outbox WHERE signal_type = 'participant.team.size_changed' ORDER BY 1")
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var captain uuid.UUID
		var text string
		require.NoError(t, rows.Scan(&captain, &text))
		captains, texts = append(captains, captain), append(texts, text)
	}
	require.NoError(t, rows.Err())
	return captains, texts
}

// Only the captains of the teams this very save takes access from are written to, once, and only when it saves. The
// question carries the ready text of the template; sent unchanged it is not the organiser's own.
func TestTeamSize_CaptainsAreToldOnce(t *testing.T) {
	for name, tc := range map[string]struct{ edit, sent string }{"ready text": {"", ""}, "own words": {"Свої слова", "Свої слова"}} {
		t.Run(name, func(t *testing.T) {
			f := newSizeFixture(t)
			require.NoError(t, startupdefaults.Seed(context.Background(), f.db.Queries))
			question := asked(t, f.save(t, 1, 2, nil))
			ready := question["Message"].(string)
			require.Equal(t, "Організатори змінили розмір команди: тепер від 1 до 2 учасників. Ваша команда поки не може брати участь. Змініть склад до початку заходу.", ready)
			// the line is about the first team that is really left out, not an invented one
			require.Equal(t, "Команда «"+question["Names"].([]string)[0]+"»: 3 учасники, потрібно від 1 до 2", question["Example"])
			message := tc.edit
			if message == "" {
				message = ready
			}
			one := int32(1)
			input := f.input(t, 1, 2, &one)
			input.CaptainsMessage = &message
			captains, _ := f.notices(t)
			require.Empty(t, captains, "nothing is sent with the question")
			for range 2 { // the second is a retry of a saved change
				_, err := f.uc.UpdateEventConfig(context.Background(), f.eventID, input, f.ownerID)
				require.NoError(t, err)
			}
			var captain uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT captain_id FROM event_teams WHERE id = $1", f.redID).Scan(&captain))
			captains, texts := f.notices(t)
			require.Equal(t, []uuid.UUID{captain}, captains)
			require.Equal(t, []string{tc.sent}, texts)
		})
	}
}

func TestTeamSize_ATeamIsOfTwoOrMore(t *testing.T) {
	f := newSizeFixture(t)
	require.ErrorIs(t, f.save(t, 1, 1, nil), eventConfigModel.ErrTeamMaximumTooSmall.Err())
	// An event saved earlier with one stays as it is: other settings are saved.
	f.exec(t, "UPDATE event_configs SET max_team_size = 1, min_team_size = 1 WHERE event_id = $1", f.eventID)
	require.NoError(t, f.save(t, 1, 1, nil))
}

// The change waits for the lock of the roster: what another transaction did meanwhile (a join, the start) counts.
func (f *sizeFixture) saveBehind(t *testing.T, minimum, maximum int32, change string, args ...any) error {
	t.Helper()
	ctx := context.Background()
	input := f.input(t, minimum, maximum, nil)
	tx, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, "SELECT id FROM events WHERE id = $1 FOR UPDATE", f.eventID)
	require.NoError(t, err)
	done := make(chan error, 1)
	go func() {
		_, saveErr := f.uc.UpdateEventConfig(ctx, f.eventID, input, f.ownerID)
		done <- saveErr
	}()
	select {
	case err = <-done:
		t.Fatalf("the change must wait for the roster lock, got %v", err)
	case <-time.After(500 * time.Millisecond):
	}
	_, err = tx.Exec(ctx, change, args...)
	require.NoError(t, err)
	require.NoError(t, tx.Commit(ctx))
	select {
	case err = <-done:
		return err
	case <-time.After(10 * time.Second):
		t.Fatal("the change did not finish")
		return nil
	}
}

func TestTeamSize_JoinAtTheSameMomentIsCounted(t *testing.T) {
	f := newSizeFixture(t)
	question := asked(t, f.saveBehind(t, 1, 3, "UPDATE event_teams SET member_count = 4 WHERE id = $1", f.redID))
	require.Equal(t, 1, question["Teams"])
}

// The start may come between the question about the teams and the confirmed save: the confirmation changes nothing then.
func TestTeamSize_StartBetweenTheQuestionAndTheSave(t *testing.T) {
	f := newSizeFixture(t)
	question := asked(t, f.save(t, 1, 2, nil))
	teams := int32(question["Teams"].(int))
	input := f.input(t, 1, 2, &teams)
	f.exec(t, "UPDATE events SET publish_at = now() - interval '2 hours', start_at = now() - interval '1 minute' WHERE id = $1", f.eventID)
	_, err := f.uc.UpdateEventConfig(context.Background(), f.eventID, input, f.ownerID)
	require.ErrorIs(t, err, eventConfigModel.ErrTeamSizeLocked.Err())
	require.True(t, f.admitted(t, f.redID))
}

// sizingAgent sizes the VPN of a team's group by the number of its people.
type sizingAgent struct{ *standAgent }

func (sizingAgent) GroupSizes(plan infraModel.GroupPlan) (infraModel.GroupSizes, bool) {
	return infraModel.GroupSizes{VPN: resourcesModel.Amount{CPUMillicores: int64(100 * plan.MaxUsers), MemoryBytes: int64(plan.MaxUsers) << 20}}, true
}

// peopleGate is a reservation that holds a team's group of at most so many people.
type peopleGate struct{ cpu int64 }

func (g *peopleGate) HoldsForAllTeams(_ context.Context, _ uuid.UUID, perTeam resourcesModel.Amount, _ int, _ resourcesModel.Amount) error {
	if perTeam.CPUMillicores > g.cpu {
		return calModel.ErrNotEnoughReserved.Err()
	}
	return nil
}

func TestTeamSize_MaximumTheReservationCannotHold(t *testing.T) {
	f := newSizeFixture(t)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: sizingAgent{f.agent},
	})
	gate := &peopleGate{cpu: 1 << 40}
	uc.SetResourceGate(gate)
	f.uc = uc
	f.exec(t, "UPDATE events SET infrastructure_allowed = true WHERE id = $1", f.eventID)
	// Room for what the tasks ask for and a group of seven people.
	plan, err := uc.GetResourcePlan(context.Background(), f.eventID)
	require.NoError(t, err)
	gate.cpu = plan.PerTeam.CPUMillicores + 200

	require.NoError(t, f.save(t, 1, 7, nil))
	err = f.save(t, 1, 20, nil)
	require.ErrorIs(t, err, calModel.ErrNotEnoughReserved.Err())
	var refusal interface{ PublicContext() map[string]any }
	require.True(t, errors.As(err, &refusal))
	require.Equal(t, int32(7), refusal.PublicContext()["FitsMax"])
	require.Equal(t, true, refusal.PublicContext()["Book"])
	// Lowering asks for nothing.
	require.NoError(t, f.save(t, 1, 4, nil))
}

func TestTeamSize_LockedByTheStart(t *testing.T) {
	f := newSizeFixture(t)
	err := f.saveBehind(t, 1, 4, "UPDATE events SET publish_at = now() - interval '2 hours', start_at = now() - interval '1 minute' WHERE id = $1", f.eventID)
	require.ErrorIs(t, err, eventConfigModel.ErrTeamSizeLocked.Err())
	require.ErrorIs(t, f.save(t, 1, 4, nil), eventConfigModel.ErrTeamSizeLocked.Err())
}
