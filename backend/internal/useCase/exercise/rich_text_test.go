package exercise_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const (
	goodDocument = `{"root":{"type":"root","children":[]}}`
	// The shape CyberBrain wrote: an object, but not a document; a page shows nothing for it.
	badDocument = `{"root":{"type":"text","text":"Read the page."}}`
)

func TestImportRefusesATextThatIsNotADocument(t *testing.T) {
	archive := func(schema, story, description, hint, doc string) []byte {
		body := fmt.Sprintf(`{"schema":"cib-exercise/%s","exercise":{"name":"Rich text"},"versions":[{"narrative":{"story":%s},"variants":[{"topology":{},"tasks":[
			{"name":"Read","description":%s,"hints":[{"level":"nudge","text":%q}]},
			{"name":"Theory","kind":"theory","content":[{"type":"text","doc":%s}]}]}]}]}`, schema, story, description, hint, doc)
		if schema == "1.0" {
			body = fmt.Sprintf(`{"schema":"cib-exercise/1.0","exercise":{"name":"Rich text"},"versions":[{"narrative":{"story":%s},"variants":[{"topology":{},"tasks":[
				{"name":"Read","description":%s,"hints":[{"level":"nudge","text":%q}]}]}]}]}`, story, description, hint)
		}
		out, err := exercise.BuildArchiveV1(map[string][]byte{"exercise.json": []byte(body)})
		require.NoError(t, err)
		return out
	}
	parse := func(data []byte) error {
		_, err := exercise.ParseExerciseArchive(data, "", exerciseModel.DefaultArchiveLimits())
		return err
	}
	plain := `"plain text"`

	for _, schema := range []string{"1.0", "2.0"} {
		require.NoError(t, parse(archive(schema, plain, plain, "a hint", plain)), schema)
		require.NoError(t, parse(archive(schema, goodDocument, goodDocument, goodDocument, goodDocument)), schema)
		require.NoError(t, parse(archive(schema, "null", plain, `{"a":1} is JSON`, plain)), "a hint about JSON is text")
	}
	refused := []struct{ story, description, hint, doc, field string }{
		{badDocument, plain, "h", plain, "story"},
		{plain, badDocument, "h", plain, "description"},
		{plain, `{}`, "h", plain, "description"},
		{plain, `{"root":{"type":"root"}}`, "h", plain, "description"},
		{plain, plain, badDocument, plain, "hints[1].text"},
		{plain, plain, "h", badDocument, "content[1].doc"},
	}
	for _, c := range refused {
		err := parse(archive("2.0", c.story, c.description, c.hint, c.doc))
		require.ErrorIs(t, err, exerciseModel.ErrRichTextInvalid.Err(), c.field)
		context := publicContext(t, err)
		require.Equal(t, c.field, context["field"])
		require.Contains(t, context["path"], "versions[1]", c.field)
	}
}

func TestSaveDraftRefusesATextThatIsNotADocumentAndStillReadsAStoredOne(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "rich@test.test", now)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	testhelpers.GiveRole(t, db, user.ID, "super_admin")
	repo := exerciseRepo.New(db.Queries)
	entity, err := exerciseModel.NewExercise("Rich text", "", nil, user.ID, now)
	require.NoError(t, err)
	entity, err = repo.Create(ctx, entity)
	require.NoError(t, err)
	task := exerciseModel.Task{ID: uuid.Must(uuid.NewV7()), Name: "Read", Description: []byte(badDocument)}
	variants := []exerciseModel.Variant{{Tasks: []exerciseModel.Task{task}}}
	// Stored before the check existed.
	_, err = repo.ForceUpsertDraft(ctx, entity.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: variants}, now, uuid.NullUUID{})
	require.NoError(t, err)
	stored, err := repo.GetDraft(ctx, entity.ID)
	require.NoError(t, err, "a stored text is read as it is")
	require.JSONEq(t, badDocument, string(stored.Variants[0].Tasks[0].Description))

	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, CatalogUoW: postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))})
	save := func() error {
		_, saveErr := uc.SaveDraft(ctx, entity.ID, exercise.SaveDraftInput{Variants: variants, Revision: stored.Revision(), SavedBy: user.ID})
		return saveErr
	}
	err = save()
	require.ErrorIs(t, err, exerciseModel.ErrRichTextInvalid.Err())
	require.Equal(t, "description", publicContext(t, err)["field"])
	require.Equal(t, 1, publicContext(t, err)["variant"])

	variants[0].Tasks[0].Description = []byte(goodDocument)
	require.NoError(t, save())
}
