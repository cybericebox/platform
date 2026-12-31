package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// platformRole is a person who holds a role of the platform.
func (f *flagAttemptFixture) platformRole(t *testing.T, role string) uuid.UUID {
	t.Helper()
	person := f.somebody(t, role)
	f.run(t, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('user', $1, $2)`, person, role)
	return person
}

func (f *flagAttemptFixture) somebody(t *testing.T, name string) uuid.UUID {
	t.Helper()
	person := uuid.Must(uuid.NewV7())
	f.run(t, `INSERT INTO users (id, email, status, created_at) VALUES ($1, $2, 'active', now())`, person, name+"@example.test")
	return person
}

func (f *flagAttemptFixture) takesPart(t *testing.T, person uuid.UUID, status participantModel.Status) {
	t.Helper()
	f.run(t, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())
		ON CONFLICT (event_id, user_id) DO UPDATE SET status = EXCLUDED.status`, f.eventID, person, int16(status))
}

// organiserBoard asks for the board of the organisers and for a check of an answer there.
func (f *flagAttemptFixture) organiserBoard(person uuid.UUID) (board, answer error) {
	_, board = f.uc.ListModeratorsBoard(f.signedIn(person), f.eventID)
	_, answer = f.uc.SubmitModeratorsChallenge(f.signedIn(person), f.eventID, person, f.staticChallenge,
		event.SubmitChallengeInput{Answer: "ICE{wrong}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	return board, answer
}

func (f *flagAttemptFixture) requireRefused(t *testing.T, person uuid.UUID) {
	t.Helper()
	board, answer := f.organiserBoard(person)
	require.ErrorIs(t, board, eventManagerModel.ErrEventManagementForbidden.Err())
	require.ErrorIs(t, answer, eventManagerModel.ErrEventManagementForbidden.Err())
}

// siteOpen is what the site of the event is served by.
func (f *flagAttemptFixture) siteOpen(t *testing.T) bool {
	t.Helper()
	var tag string
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT tag FROM events WHERE id = $1`, f.eventID).Scan(&tag))
	site, err := f.uc.ResolveEventByTag(context.Background(), tag, time.Now())
	require.NoError(t, err)
	return site.Open
}

func TestApprovedParticipantIsNoOrganiserWhileTheEventIsOpen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	admin := f.platformRole(t, "super_admin")
	board, answer := f.organiserBoard(admin)
	require.NoError(t, board)
	require.NoError(t, answer)

	f.takesPart(t, admin, participantModel.StatusApproved)
	require.True(t, f.siteOpen(t))
	f.requireRefused(t, admin)
	// Over is not closed: the participants still look at their event.
	f.shiftLifecycle(t, -3*time.Hour, -time.Hour)
	require.True(t, f.siteOpen(t))
	f.requireRefused(t, admin)
}

func TestApprovedOrganiserSeesTheBoardOfAClosedEvent(t *testing.T) {
	closed := map[string]string{
		"withdrawn":        `UPDATE events SET start_at = now() - interval '3 hours', finish_at = now() - interval '2 hours', withdraw_at = now() - interval '1 hour' WHERE id = $1`,
		"not published":    `UPDATE events SET publish_at = now() + interval '1 hour', start_at = now() + interval '2 hours', finish_at = now() + interval '3 hours', withdraw_at = NULL WHERE id = $1`,
		"publication held": `UPDATE events SET publish_held_at = now() WHERE id = $1`,
	}
	for name, close := range closed {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			admin := f.platformRole(t, "super_admin")
			f.takesPart(t, admin, participantModel.StatusApproved)
			f.run(t, close, f.eventID)
			require.False(t, f.siteOpen(t))

			board, _ := f.organiserBoard(admin)
			require.NoError(t, board)
			// The pages of a participant stay those of a participant.
			require.False(t, f.plays(t, admin))
			// A participant without a right of the event gets nothing by the closing.
			f.requireRefused(t, f.captainID)

			// Open again: an ordinary participant from this moment.
			f.run(t, `UPDATE events SET publish_held_at = NULL WHERE id = $1`, f.eventID)
			f.shiftLifecycle(t, -10*time.Minute, 2*time.Hour)
			require.True(t, f.siteOpen(t))
			f.requireRefused(t, admin)
		})
	}
}

func TestAnUnapprovedApplicationDoesNotHoldAnOrganiser(t *testing.T) {
	for name, status := range map[string]participantModel.Status{"pending": participantModel.StatusPending, "declined": participantModel.StatusRejected} {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			people := map[string]uuid.UUID{
				"platform": f.platformRole(t, "super_admin"),
				"named":    f.roleOfEvent(t, "both", rights.EventPreview, rights.EventLabsModteam),
			}
			for _, person := range people {
				f.takesPart(t, person, status)
				board, answer := f.organiserBoard(person)
				require.NoError(t, board)
				require.NoError(t, answer)
				// The page of the application still tells of the application itself.
				join, err := f.uc.GetJoinInfo(f.signedIn(person), f.eventID, person)
				require.NoError(t, err)
				require.Equal(t, status, join.Status)
			}
			applicant := f.somebody(t, "applicant")
			f.takesPart(t, applicant, status)
			f.requireRefused(t, applicant)
			// Half of the rights is still not enough.
			half := f.roleOfEvent(t, "half", rights.EventLabsModteam)
			f.takesPart(t, half, status)
			f.requireRefused(t, half)
		})
	}
}
