package exercise_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// narrativeFile puts a file of the given type in the media tables for its owner, the way an upload leaves it.
func narrativeFile(t *testing.T, db *testhelpers.TestDB, owner uuid.UUID, contentType string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	hash := uuid.Must(uuid.NewV4()).String()
	_, err := db.Pool.Exec(ctx, `INSERT INTO file_blobs (content_hash, size_bytes, created_at) VALUES ($1, 10, now())`, hash)
	require.NoError(t, err)
	id := uuid.Must(uuid.NewV7())
	_, err = db.Pool.Exec(ctx, `INSERT INTO files (id, name, content_type, size_bytes, content_hash, created_at, created_by) VALUES ($1, 'cover', $2, 10, $3, now(), $4)`, id, contentType, hash, owner)
	require.NoError(t, err)
	return id
}

func narrativeUseCase(db *testhelpers.TestDB) *exercise.ExerciseUseCase {
	media := newFakeMedia()
	base := postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))
	return exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, Media: media, CatalogUoW: base})
}

// referenced lists the files a version references (what keeps them from the media GC).
func referenced(t *testing.T, db *testhelpers.TestDB, version uuid.UUID) []uuid.UUID {
	t.Helper()
	rows, err := db.Pool.Query(context.Background(), `SELECT file_id FROM file_references WHERE ref_type = $1 AND ref_id = $2`, mediaModel.RefTypeExerciseVersion, version)
	require.NoError(t, err)
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		require.NoError(t, rows.Scan(&id))
		ids = append(ids, id)
	}
	require.NoError(t, rows.Err())
	return ids
}

func TestSaveDraft_TheNarrativeIsStoredAndAClientThatDoesNotSendItKeepsIt(t *testing.T) {
	db, ctx, user, e := correctionTarget(t)
	uc := narrativeUseCase(db)
	repo := exerciseRepo.New(db.Queries)
	cover := narrativeFile(t, db, user.ID, "image/png")
	narrative := exerciseModel.Narrative{
		CoverFileID: &cover,
		Story:       json.RawMessage(`{"root":{"type":"root","children":[]}}`),
	}
	view, err := uc.SaveDraft(ctx, e.ID, exercise.SaveDraftInput{SavedBy: user.ID, Narrative: &narrative})
	require.NoError(t, err)
	require.Equal(t, narrative, view.Narrative)
	require.Contains(t, referenced(t, db, view.ID), cover, "the cover is referenced from the version like an attachment, so it is kept")

	// An older client saves the content and knows nothing of the narrative: what is stored stays.
	again, err := uc.SaveDraft(ctx, e.ID, exercise.SaveDraftInput{SavedBy: user.ID, Revision: view.Revision, AdminNote: "later"})
	require.NoError(t, err)
	require.Equal(t, narrative, again.Narrative)
	require.Contains(t, referenced(t, db, again.ID), cover)
	stored, err := repo.GetDraft(ctx, e.ID)
	require.NoError(t, err)
	require.Equal(t, narrative, stored.Narrative)
	require.Equal(t, "later", stored.AdminNote)

	// A client that sends an empty narrative clears it.
	empty := exerciseModel.Narrative{}
	cleared, err := uc.SaveDraft(ctx, e.ID, exercise.SaveDraftInput{SavedBy: user.ID, Revision: again.Revision, Narrative: &empty})
	require.NoError(t, err)
	require.True(t, cleared.Narrative.IsZero())
	require.Empty(t, referenced(t, db, cleared.ID), "no cover, no reference")
}

func TestSaveDraft_TheNarrativeIsChecked(t *testing.T) {
	db, ctx, user, e := correctionTarget(t)
	uc := narrativeUseCase(db)
	otherUser, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "cover-other@test.test", importJobT0))
	require.NoError(t, err)
	other := otherUser.ID
	pdf := narrativeFile(t, db, user.ID, "application/pdf")
	foreign := narrativeFile(t, db, other, "image/png")
	ghost := uuid.Must(uuid.NewV7())
	for _, tc := range []struct {
		name string
		n    exerciseModel.Narrative
		want error
	}{
		{"a cover that is not a picture", exerciseModel.Narrative{CoverFileID: &pdf}, exerciseModel.ErrNarrativeInvalid.Err()},
		{"a cover that does not exist", exerciseModel.Narrative{CoverFileID: &ghost}, mediaModel.ErrFileNotFound.Err()},
		{"another person's cover", exerciseModel.Narrative{CoverFileID: &foreign}, mediaModel.ErrFileNotFound.Err()},
		{"a story that is not a document", exerciseModel.Narrative{Story: json.RawMessage(`"text"`)}, exerciseModel.ErrNarrativeInvalid.Err()},
		{"a story with a substitution", exerciseModel.Narrative{Story: json.RawMessage(`{"root":{"type":"root","children":[],"t":"{{var.x}}"}}`)}, exerciseModel.ErrNarrativeInvalid.Err()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			n := tc.n
			_, err := uc.SaveDraft(ctx, e.ID, exercise.SaveDraftInput{SavedBy: user.ID, Narrative: &n})
			if !errors.Is(err, tc.want) {
				t.Fatalf("SaveDraft = %v, want %v", err, tc.want)
			}
		})
	}
}
