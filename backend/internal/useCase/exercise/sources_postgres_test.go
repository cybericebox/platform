package exercise_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"testing"
	"time"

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

// sourcesMedia keeps the bytes of the files it stores, with their rows in the database.
type sourcesMedia struct {
	postgresArchiveMedia
	bodies map[uuid.UUID][]byte
}

func (m sourcesMedia) UploadLargeFile(ctx context.Context, name, kind string, r io.Reader, by uuid.UUID, _ int64) (mediaModel.File, error) {
	body, err := io.ReadAll(r)
	if err != nil {
		return mediaModel.File{}, err
	}
	row, err := m.q.CreateFile(ctx, postgres.CreateFileParams{ID: uuid.Must(uuid.NewV7()), Name: name, ContentType: kind, SizeBytes: int64(len(body)),
		ContentHash: fmt.Sprintf("%x", sha256.Sum256(body)), CreatedAt: time.Now(), CreatedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}})
	m.bodies[row.ID] = body
	return mediaModel.File{ID: row.ID}, err
}

func (m sourcesMedia) StreamFile(_ context.Context, id uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	body, ok := m.bodies[id]
	if !ok {
		return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
	}
	return io.NopCloser(bytes.NewReader(body)), mediaModel.File{ID: id, Name: "sources.zip"}, nil
}

func TestModuleSources(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	lim := exerciseModel.DefaultArchiveLimits()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "sources@test.test", importJobT0)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	testhelpers.GiveRole(t, db, user.ID, "super_admin")
	media := sourcesMedia{postgresArchiveMedia{newFakeMedia(), db.Queries}, map[uuid.UUID][]byte{}}
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, Media: media,
		CatalogUoW: postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))})
	actor := exercise.Actor{UserID: user.ID}
	repo := exerciseRepo.New(db.Queries)

	references := func() (n int) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT count(*) FROM file_references WHERE ref_type = 'exercise_sources'`).Scan(&n))
		return n
	}

	archive, err := exercise.BuildArchiveV1(map[string][]byte{
		"exercise.json": []byte(sourcesDocument), "sources/Dockerfile": []byte("FROM scratch"), "sources/app/main.go": []byte("package main"),
	})
	require.NoError(t, err)
	created, err := uc.ImportExerciseArchive(ctx, exercise.ImportExerciseInput{Archive: archive, CreatedBy: user.ID})
	require.NoError(t, err)

	view, err := uc.GetExerciseFor(ctx, actor, created.ID)
	require.NoError(t, err)
	require.Equal(t, &exercise.SourcesView{Files: 2, Size: 24}, view.Sources)
	draft, err := repo.GetDraft(ctx, created.ID)
	require.NoError(t, err)
	require.NotNil(t, draft.Sources)
	require.Equal(t, 1, references())

	// The packed file is downloadable by no one: it has no uploader and no reference of the kind readers follow.
	err = uc.AuthorizeFileDownload(ctx, actor, mediaModel.File{ID: draft.Sources.FileID})
	require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err())

	// An export carries them only when asked, and only password-protected.
	plain, err := uc.ExportExerciseArchive(ctx, created.ID, exercise.ExportOptions{}, lim)
	require.NoError(t, err)
	parsed, err := exercise.ParseExerciseArchive(plain, "", lim)
	require.NoError(t, err)
	require.Empty(t, parsed.Sources)
	full, err := uc.ExportExerciseArchive(ctx, created.ID, exercise.ExportOptions{IncludeSources: true, Password: "pw"}, lim)
	require.NoError(t, err)
	_, err = exercise.ReadArchiveV1(bytes.NewReader(full), lim)
	require.Error(t, err, "the archive is encrypted")
	parsed, err = exercise.ParseExerciseArchive(full, "pw", lim)
	require.NoError(t, err)
	require.Equal(t, "package main", string(parsed.Sources["app/main.go"]))

	// Who only reads the module does not learn that it keeps sources.
	reader := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: onlyViews(), Repo: db.Queries, Media: media})
	seen, err := reader.GetExerciseFor(ctx, actor, created.ID)
	require.NoError(t, err)
	require.Nil(t, seen.Sources)

	// Publishing, a checkpoint and a copy carry them; each version holds the file.
	_, err = repo.Publish(ctx, created.ID, importJobT0)
	require.NoError(t, err)
	_, err = uc.CreateCheckpoint(ctx, created.ID, user.ID, "kept")
	require.NoError(t, err)
	duplicate, err := uc.DuplicateExercise(ctx, actor, created.ID, "Built task copy")
	require.NoError(t, err)
	copied, err := repo.GetDraft(ctx, duplicate.ID)
	require.NoError(t, err)
	require.Equal(t, draft.Sources, copied.Sources)
	require.Equal(t, 3, references())

	// A re-import replaces the content, the sources with it: the published version keeps its own.
	bare, err := exercise.BuildArchiveV1(map[string][]byte{"exercise.json": []byte(sourcesDocument)})
	require.NoError(t, err)
	sources := newPostgresSources(t, db)
	uc.SetArchiveImport(exercise.ArchiveImportDependencies{Sources: sources})
	// The assistant's save was given no sources, so an edit without them keeps them; an ordinary import replaces all.
	for _, edited := range []bool{true, false} {
		id := uuid.Must(uuid.NewV7())
		sources.stage(id, user.ID, bare, mediaModel.UploadPurposeExerciseArchive)
		in := exercise.PreviewArchiveInput{UploadID: id, FixedExerciseID: created.ID}
		preview, err := uc.PreviewArchiveImport(ctx, actor, in)
		require.NoError(t, err)
		_, err = uc.CommitArchiveImport(ctx, actor, exercise.CommitArchiveInput{PreviewArchiveInput: in, RestoreKeptSecrets: edited,
			ConfirmedUpdates: []exercise.ConfirmedImportUpdate{{ItemKey: preview.Items[0].ItemKey, Revision: preview.Items[0].ConfirmationRevision, ReplaceDraft: true}}})
		require.NoError(t, err)
		draft, err = repo.GetDraft(ctx, created.ID)
		require.NoError(t, err)
		require.Equal(t, edited, draft.Sources != nil)
	}
	view, err = uc.GetExerciseFor(ctx, actor, created.ID)
	require.NoError(t, err)
	require.Nil(t, view.Sources)
	entity, err := repo.GetByID(ctx, created.ID)
	require.NoError(t, err)
	published, err := repo.GetVersion(ctx, entity.PublishedVersionID.UUID)
	require.NoError(t, err)
	require.NotNil(t, published.Sources)

	// Removing the modules releases every reference.
	for _, id := range []uuid.UUID{created.ID, duplicate.ID} {
		require.NoError(t, uc.DeleteExercise(ctx, id))
	}
	require.Zero(t, references())
}
