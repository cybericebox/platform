package exercise_test

import (
	"context"
	"testing"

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

// listedTasks are one task of every answer kind that lists what is right.
func listedTasks() []exerciseModel.Task {
	description := []byte(`{"root":{"type":"root","children":[{"type":"paragraph","children":[{"type":"text","text":"Answer."}]}]}}`)
	task := func(key string, answer exerciseModel.AnswerCheck) exerciseModel.Task {
		return exerciseModel.Task{Key: key, Name: "Task " + key, Difficulty: exerciseModel.DifficultyEasy, Description: description,
			Check: exerciseModel.Check{Answer: &answer}}
	}
	options := func(second bool) []exerciseModel.AnswerOption {
		return []exerciseModel.AnswerOption{{Text: "ARP", Correct: true}, {Text: "DNS", Correct: second}, {Text: "FTP"}}
	}
	return []exerciseModel.Task{
		task("spelled", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Accept: []string{"ARP"}, IgnoreCase: true}),
		task("shaped", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Pattern: "(tcp/)?80"}),
		task("single", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeOne, Options: options(false)}),
		task("several", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany, Options: options(true)}),
		task("matched", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMatch,
			Pairs:       []exerciseModel.AnswerPair{{Left: "HTTP", Right: "80"}, {Left: "SSH", Right: "22"}},
			Distractors: []exerciseModel.AnswerItem{{Text: "25"}}}),
		task("flag", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeFlag, Values: []string{"ICE{one}"}}),
	}
}

// ownValuesOnly is a linked variant as the editor sends it: a flag of its own and nothing else.
func ownValuesOnly(base uuid.UUID) exerciseModel.Variant {
	linked := exerciseModel.Variant{LinkedTo: uuid.NullUUID{UUID: base, Valid: true}}
	for _, task := range listedTasks() {
		answer := exerciseModel.AnswerCheck{Type: task.Check.Answer.Type}
		if task.Key == "flag" {
			answer.Values = []string{"ICE{two}"}
		}
		linked.Tasks = append(linked.Tasks, exerciseModel.Task{Key: task.Key, Name: task.Name, Check: exerciseModel.Check{Answer: &answer}})
	}
	return linked
}

func requireSameAnswers(t *testing.T, variants []exerciseModel.Variant) {
	t.Helper()
	require.Len(t, variants, 2)
	for i, base := range variants[0].Tasks {
		linked := variants[1].Tasks[i]
		if base.Key == "flag" {
			require.Equal(t, []string{"ICE{two}"}, linked.Check.Answer.Values)
			continue
		}
		require.NotEmpty(t, linked.Check.Answer.Key(), base.Key)
		require.Equal(t, base.Check.Answer.Key(), linked.Check.Answer.Key(), base.Key)
		require.Equal(t, itemIDsOf(*base.Check.Answer), itemIDsOf(*linked.Check.Answer), "%s: inherited items keep their ids", base.Key)
	}
}

func itemIDsOf(a exerciseModel.AnswerCheck) (ids []uuid.UUID) {
	for _, o := range a.Options {
		ids = append(ids, o.ID)
	}
	for _, p := range a.Pairs {
		ids = append(ids, p.LeftID, p.RightID)
	}
	for _, d := range a.Distractors {
		ids = append(ids, d.ID)
	}
	return ids
}

// roundTrip saves a module of a base and a linked variant, edits the base, saves again, publishes, exports and
// imports the archive back. It checks the variants after each step and returns the imported version.
func roundTrip(t *testing.T, linked func(uuid.UUID) exerciseModel.Variant, check func(*testing.T, []exerciseModel.Variant)) exerciseModel.ExerciseVersion {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "linked-answers@test.test", importJobT0)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	testhelpers.GiveRole(t, db, user.ID, "super_admin")
	repo := exerciseRepo.New(db.Queries)
	entity, err := exerciseModel.NewExercise("Linked answers", "", nil, user.ID, importJobT0)
	require.NoError(t, err)
	entity, err = repo.Create(ctx, entity)
	require.NoError(t, err)
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, Media: postgresArchiveMedia{newFakeMedia(), db.Queries},
		CatalogUoW: postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))})

	base := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: listedTasks()}
	saved, err := uc.SaveDraft(ctx, entity.ID, exercise.SaveDraftInput{Variants: []exerciseModel.Variant{base, linked(base.ID)}, SavedBy: user.ID})
	require.NoError(t, err)
	draft, err := repo.GetDraft(ctx, entity.ID)
	require.NoError(t, err)
	check(t, draft.Variants)

	// The base changes and the variants are sent back as stored: what was inherited follows the base.
	variants := draft.Variants
	variants[0].Tasks[0].Check.Answer.Accept = []string{"ARP", "Address Resolution Protocol"}
	variants[0].Tasks[2].Check.Answer.Options[1].Text = "DHCP"
	saved, err = uc.SaveDraft(ctx, entity.ID, exercise.SaveDraftInput{Variants: variants, SavedBy: user.ID, Revision: saved.Revision})
	require.NoError(t, err)
	draft, err = repo.GetDraft(ctx, entity.ID)
	require.NoError(t, err)
	check(t, draft.Variants)

	_, err = uc.PublishDraft(ctx, entity.ID)
	require.NoError(t, err, "publish %s", saved.Revision)

	archive, err := uc.ExportExerciseArchive(ctx, entity.ID, exercise.ExportOptions{}, exercise.DefaultLimits())
	require.NoError(t, err)
	imported, err := uc.ImportExerciseArchive(ctx, exercise.ImportExerciseInput{Archive: archive, CreatedBy: user.ID})
	require.NoError(t, err)
	again, err := repo.GetDraft(ctx, imported.ID)
	require.NoError(t, err)
	check(t, again.Variants)
	require.NoError(t, again.ValidateForPublish())
	return again
}

func TestLinkedVariantInheritsListedAnswersThroughTheRoundTrip(t *testing.T) {
	roundTrip(t, ownValuesOnly, requireSameAnswers)
}

// A linked variant with lists of its own keeps them through the same way, with item ids of its own.
func TestLinkedVariantKeepsItsOwnListsThroughTheRoundTrip(t *testing.T) {
	own := func(base uuid.UUID) exerciseModel.Variant {
		linked := ownValuesOnly(base)
		linked.Tasks[0].Check.Answer.Accept = []string{"DHCP"}
		linked.Tasks[2].Check.Answer.Options = []exerciseModel.AnswerOption{{Text: "TCP", Correct: true}, {Text: "UDP"}}
		return linked
	}
	roundTrip(t, own, func(t *testing.T, variants []exerciseModel.Variant) {
		t.Helper()
		require.Len(t, variants, 2)
		linked := variants[1].Tasks
		require.Equal(t, []string{"DHCP"}, linked[0].Check.Answer.Accept)
		require.Len(t, linked[2].Check.Answer.Options, 2)
		require.Equal(t, "TCP", linked[2].Check.Answer.Options[0].Text)
		require.NotContains(t, itemIDsOf(*variants[0].Tasks[2].Check.Answer), linked[2].Check.Answer.Options[0].ID)
		require.Equal(t, variants[0].Tasks[1].Check.Answer.Key(), linked[1].Check.Answer.Key(), "the rest is inherited")
	})
}
