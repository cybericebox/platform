package postgres_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/exerciseRepo"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	"github.com/cybericebox/backend/internal/testhelpers"
)

func itNarrative(story string) exerciseModel.Narrative {
	cover := uuid.Must(uuid.NewV7())
	return exerciseModel.Narrative{
		CoverFileID: &cover,
		Story:       json.RawMessage(`{"root":{"story":"` + story + `"}}`),
		Solution:    json.RawMessage(`{"root":{"solution":"` + story + `"}}`),
	}
}

func TestExerciseVersionNarrativeTravelsWithTheVersion(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := exerciseRepo.New(db.Queries)
	ex := mustCreateExercise(t, repo, "Narrative travels")

	// A working copy stores what it is given and gives it back.
	content := itMetadataVariants()
	content.Narrative = itNarrative("first")
	draft, err := repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), content, itNow, uuid.NullUUID{})
	require.NoError(t, err)
	require.Equal(t, content.Narrative, draft.Narrative)

	// An old client that sends no narrative would send the empty one: the use case keeps the stored one, here the
	// repository stores exactly what it is given, so the update replaces the working copy's narrative.
	content.Narrative = itNarrative("second")
	draft, err = repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), content, itNow.Add(time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	require.Equal(t, content.Narrative, draft.Narrative)

	// Publication keeps it; the version row is the same row.
	published, err := repo.Publish(ctx, ex.ID, itNow.Add(2*time.Minute))
	require.NoError(t, err)
	require.Equal(t, content.Narrative, published.Narrative)

	// A lazily made working copy (a metadata edit) starts from the published narrative.
	before := ex.UpdatedAt
	ex.Name, ex.UpdatedAt = "Narrative travels renamed", itNow.Add(3*time.Minute)
	lazy, err := repo.ForceSaveDraftIdentity(ctx, ex, before, uuid.Must(uuid.NewV7()))
	require.NoError(t, err)
	require.Equal(t, published.Narrative, lazy.Narrative)
	differs, err := repo.DraftDiffersFromPublished(ctx, ex.ID)
	require.NoError(t, err)
	require.True(t, differs, "the rename is an unpublished change")

	// Only the narrative differs: the draft still counts as changed.
	_, err = repo.ForceDiscard(ctx, ex.ID)
	require.NoError(t, err)
	same := itMetadataVariants()
	same.Narrative = published.Narrative
	_, err = repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), same, itNow.Add(4*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	// the published variants carry generated ids, so compare through a draft made from the published version
	_, err = repo.ForceDiscard(ctx, ex.ID)
	require.NoError(t, err)
	fromPublished, err := repo.CreateDraftFrom(ctx, ex.ID, published.ID, uuid.Must(uuid.NewV7()), itNow.Add(5*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	require.Equal(t, published.Narrative, fromPublished.Narrative, "a draft cloned from a version carries its narrative")
	differs, err = repo.DraftDiffersFromPublished(ctx, ex.ID)
	require.NoError(t, err)
	require.False(t, differs, "a clone of the published version has no unpublished change")
	changed := fromPublished
	changed.Narrative = itNarrative("third")
	_, err = repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), changed, itNow.Add(6*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	differs, err = repo.DraftDiffersFromPublished(ctx, ex.ID)
	require.NoError(t, err)
	require.True(t, differs, "a changed story is an unpublished change")

	// A checkpoint is an immutable copy of the working copy, narrative included, and restoring it brings it back.
	checkpoint, err := repo.CreateCheckpoint(ctx, ex.ID, uuid.Must(uuid.NewV7()), "before the rewrite", itNow.Add(7*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	require.Equal(t, changed.Narrative, checkpoint.Narrative)
	rewritten := changed
	rewritten.Narrative = exerciseModel.Narrative{}
	_, err = repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), rewritten, itNow.Add(8*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	restored, err := repo.RestoreVersionPreservingDraft(ctx, ex.ID, checkpoint.ID, uuid.Must(uuid.NewV7()), itNow.Add(9*time.Minute), uuid.NullUUID{})
	require.NoError(t, err)
	require.Equal(t, checkpoint.Narrative, restored.Narrative)
	versions, err := repo.ListVersions(ctx, ex.ID)
	require.NoError(t, err)
	var preserved bool
	for _, v := range versions {
		if v.Status == exerciseModel.VersionStatusCheckpoint && v.Narrative.IsZero() {
			preserved = true // the draft that was replaced was kept as a checkpoint, with its (empty) narrative
		}
	}
	require.True(t, preserved, "restoring keeps the replaced working copy, narrative included")
}

func TestExerciseVersionNarrativeDefaultsToNothing(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := exerciseRepo.New(db.Queries)
	ex := mustCreateExercise(t, repo, "Narrative default")
	draft, err := repo.ForceUpsertDraft(ctx, ex.ID, uuid.Must(uuid.NewV7()), itMetadataVariants(), itNow, uuid.NullUUID{})
	require.NoError(t, err)
	require.True(t, draft.Narrative.IsZero(), "a version saved without a narrative has none")
	var stored string
	require.NoError(t, db.Pool.QueryRow(ctx, `SELECT narrative::text FROM exercise_versions WHERE id = $1`, draft.ID).Scan(&stored))
	require.Equal(t, "{}", stored)
	_, err = db.Pool.Exec(ctx, `UPDATE exercise_versions SET narrative = '[]' WHERE id = $1`, draft.ID)
	require.Error(t, err, "the narrative is a JSON object")
}
