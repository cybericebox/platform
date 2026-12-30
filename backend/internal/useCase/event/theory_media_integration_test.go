package event_test

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// seekMedia is the storage of the test: every file is there.
type seekMedia struct{ event.BrandMedia }

func (seekMedia) StreamFile(_ context.Context, id uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	return io.NopCloser(bytes.NewReader([]byte("x"))), mediaModel.File{ID: id}, nil
}

func (seekMedia) OpenFileSeek(_ context.Context, id uuid.UUID) (io.ReadSeekCloser, mediaModel.File, error) {
	return struct {
		io.ReadSeeker
		io.Closer
	}{bytes.NewReader([]byte("x")), io.NopCloser(nil)}, mediaModel.File{ID: id}, nil
}

// Only the pictures and films of a theory task the team can read now are served inside the page.
func TestTheoryMediaFollowsTheAccessRuleOfTheTask(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	f.pass(t)

	poster, subtitles := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	image, film, file, attached, practice := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	snapshot := fmt.Sprintf(`{"name":"Theory","kind":"theory","content":[{"type":"image","file_id":"%s"},{"type":"video","file_id":"%s","poster":{"file_id":"%s","name":"p.png"},"subtitles":{"file_id":"%s","name":"s.vtt"}},{"type":"file","file_id":"%s","name":"a.pcap"}],"attachments":[{"file_id":"%s","name":"b.png"}]}`, image, film, poster, subtitles, file, attached)
	exec(`UPDATE team_challenges SET snapshot = $3 WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.staticChallenge, snapshot)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now), BrandMedia: seekMedia{},
	})
	show := func(eventID, challengeID, fileID uuid.UUID) error {
		content, _, err := uc.StreamOwnChallengeMedia(ctx, eventID, captain, challengeID, fileID)
		if err == nil {
			require.NoError(t, content.Close())
		}
		return err
	}
	notFound := mediaModel.ErrFileNotFound.Err()

	f.shiftLifecycle(t, time.Hour, 2*time.Hour)
	require.Error(t, show(f.eventID, f.staticChallenge, image), "before the start")

	f.shiftLifecycle(t, -time.Minute, time.Hour)
	require.NoError(t, show(f.eventID, f.staticChallenge, image))
	require.NoError(t, show(f.eventID, f.staticChallenge, film))
	// The poster and the subtitles follow the film: the same rule, before, during and on a part not open.
	require.NoError(t, show(f.eventID, f.staticChallenge, poster))
	require.NoError(t, show(f.eventID, f.staticChallenge, subtitles))
	for name, id := range map[string]uuid.UUID{"a downloadable block": file, "an attachment": attached, "another file": uuid.Must(uuid.NewV7())} {
		require.ErrorIs(t, show(f.eventID, f.staticChallenge, id), notFound, name)
	}
	require.ErrorIs(t, show(f.eventID, f.infraOne, image), notFound, "through another task")
	require.Error(t, show(uuid.Must(uuid.NewV7()), f.staticChallenge, image), "another event")

	// A practice task never shows a file inside the page, whatever it attaches.
	exec(`UPDATE team_challenges SET snapshot = $3 WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.staticChallenge,
		fmt.Sprintf(`{"name":"Practice","content":[{"type":"image","file_id":"%s"}],"attachments":[{"file_id":"%s","name":"a.png"}]}`, practice, practice))
	require.ErrorIs(t, show(f.eventID, f.staticChallenge, practice), notFound)

	// A part that is not open answers as it does for the task itself.
	exec(`UPDATE team_challenges SET snapshot = $3 WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.staticChallenge, snapshot)
	part := uuid.Must(uuid.NewV7())
	f.openingPart(t)
	exec(`INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at)
		VALUES ($1, $2, 'Final', now() + interval '1 hour', now() + interval '2 hours', now(), now())`, part, f.eventID)
	exec(`UPDATE event_exercises SET stage_id = $2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge, part)
	for _, id := range []uuid.UUID{image, poster, subtitles} {
		require.ErrorIs(t, show(f.eventID, f.staticChallenge, id), notFound)
	}

	// The moderators' board serves the same pictures to show them inside the page; a downloadable block stays a download.
	exec(`UPDATE event_exercises SET stage_id = NULL WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge)
	moderators := func(fileID uuid.UUID) (bool, error) {
		content, _, err := uc.StreamModeratorsChallengeAttachment(f.signedInFrom(ctx, f.ownerID), f.eventID, f.staticChallenge, fileID)
		if err != nil {
			return false, err
		}
		require.NoError(t, content.Close())
		_, shown := content.(mediaModel.Shown)
		return shown, nil
	}
	_, _ = moderators(image) // the first read creates the moderators' team
	exec(`INSERT INTO team_challenges SELECT (jsonb_populate_record(c, jsonb_build_object('id', $3::uuid,
		'event_team_id', (SELECT id FROM event_teams WHERE event_id = $4 AND moderators)))).*
		FROM team_challenges c WHERE c.event_team_id = $1 AND c.event_challenge_id = $2
		ON CONFLICT (event_team_id, event_challenge_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, readiness = EXCLUDED.readiness`, f.blueID, f.staticChallenge, uuid.Must(uuid.NewV7()), f.eventID)
	var err error
	for _, id := range []uuid.UUID{image, film, poster, subtitles} {
		var shown bool
		shown, err = moderators(id)
		require.NoError(t, err)
		require.True(t, shown)
	}
	shown, err := moderators(attached)
	require.NoError(t, err)
	require.False(t, shown, "an attachment is saved, not shown")
	_, err = moderators(uuid.Must(uuid.NewV7()))
	require.ErrorIs(t, err, notFound)

	// The board names the files of the file blocks with their sizes.
	exec(`UPDATE event_exercises SET stage_id = NULL WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge)
	_, err = f.db.Queries.CreateFile(ctx, postgres.CreateFileParams{ID: file, Name: "a.pcap", ContentType: "application/octet-stream", SizeBytes: 4096,
		ContentHash: strings.Repeat("a", 64), ObjectKey: "a", CreatedAt: time.Now()})
	require.NoError(t, err)
	board, err := uc.ListOwnBoard(ctx, f.eventID, captain)
	require.NoError(t, err)
	var listed []event.ChallengeFileView
	for _, challenge := range board.Challenges {
		if challenge.EventChallengeID == f.staticChallenge {
			listed = challenge.ContentFiles
		}
	}
	require.Equal(t, []event.ChallengeFileView{{FileID: file, Name: "a.pcap", Size: 4096}}, listed)
}
