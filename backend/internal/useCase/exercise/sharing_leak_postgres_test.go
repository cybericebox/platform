package exercise_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
)

// Somebody who has a module only because it is open to all events gets the accepted version from every read, and nothing
// of a later publication of its author.
// closedNotices keeps what the author was told about a closing.
type closedNotices struct {
	exercise.IProposalInbox
	reasons []string
	authors []uuid.UUID
}

func (n *closedNotices) SharingClosed(_ context.Context, p inboxUseCase.Proposal, author uuid.UUID) error {
	n.reasons, n.authors = append(n.reasons, p.DecisionNote), append(n.authors, author)
	return nil
}

func TestAStrangerDoesNotSeeTheUnacceptedVersion(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	person := func(email string) uuid.UUID {
		user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, importJobT0)
		_, err := userRepo.New(db.Queries).Create(ctx, user)
		require.NoError(t, err)
		exec(`UPDATE users SET status = 'active' WHERE id = $1`, user.ID)
		return user.ID
	}
	author, decider, organiser, outsider := person("author@test.test"), person("decider@test.test"), person("organiser@test.test"), person("outsider@test.test")
	testhelpers.GiveRole(t, db, decider, "super_admin")
	event, err := eventModel.NewEvent("strangers", "Strangers", importJobT0, importJobT0.Add(24*time.Hour), decider, importJobT0)
	require.NoError(t, err)
	event, err = eventRepo.New(db.Queries).Create(ctx, event)
	require.NoError(t, err)
	exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, event.ID, organiser)

	repo := exerciseRepo.New(db.Queries)
	module, err := exerciseModel.NewExercise("Accepted name", "accepted text", []string{"accepted"}, author, importJobT0)
	require.NoError(t, err)
	module, err = repo.Create(ctx, module)
	require.NoError(t, err)

	file := func(name string) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO file_blobs (content_hash, created_at) VALUES ($1, now())`, name)
		exec(`INSERT INTO files (id, name, content_hash, created_at) VALUES ($1, $2, $2, now())`, id, name)
		return id
	}
	publish := func(name, text, tag, task string, check exerciseModel.Check, fileID uuid.UUID) uuid.UUID {
		version := exerciseModel.ExerciseVersion{Name: name, Description: text, Tags: []string{tag}, Variants: []exerciseModel.Variant{{
			Tasks: []exerciseModel.Task{{Name: task, Difficulty: exerciseModel.DifficultyEasy, Check: check}}}}}
		_, err := repo.ForceUpsertDraft(ctx, module.ID, uuid.Must(uuid.NewV7()), version, importJobT0, uuid.NullUUID{})
		require.NoError(t, err)
		exec(`UPDATE exercise_versions SET name = $2, description = $3, tags = $4 WHERE exercise_id = $1 AND status = 'draft'`, module.ID, name, text, []string{tag})
		_, err = repo.Publish(ctx, module.ID, time.Now())
		require.NoError(t, err)
		current, err := repo.GetByID(ctx, module.ID)
		require.NoError(t, err)
		exec(`INSERT INTO file_references (ref_type, ref_id, file_id) VALUES ($1, $2, $3)`, mediaModel.RefTypeExerciseVersion, current.PublishedVersionID.UUID, fileID)
		return current.PublishedVersionID.UUID
	}
	oldFile, newFile := file("old"), file("new")
	accepted := publish("Accepted name", "accepted text", "accepted", "first task", exerciseModel.FlagCheck("ICE{one}"), oldFile)

	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil), Repo: db.Queries, Media: newFakeMedia(),
		CatalogUoW: postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))})
	as := func(id uuid.UUID) exercise.Actor { return exercise.Actor{UserID: id} }
	list := func(who uuid.UUID, f exercise.ExercisesFilter) exercise.ExercisesListResult {
		t.Helper()
		f.PageSize = 20
		result, err := uc.ListExercisesFor(ctx, as(who), f)
		require.NoError(t, err)
		return result
	}
	page := exercise.ExercisesFilter{Page: 1}

	// Only the author offers it; until it is accepted nobody else sees it.
	_, err = uc.ProposeExercise(ctx, as(decider), module.ID, "")
	require.Error(t, err)
	proposal, err := uc.ProposeExercise(ctx, as(author), module.ID, "")
	require.NoError(t, err)
	require.Empty(t, list(organiser, page).Exercises, "nothing before the offer is accepted")
	_, err = uc.RejectProposal(ctx, as(decider), proposal.ID, "  ")
	require.Error(t, err, "a refusal says why")
	_, err = uc.ApproveProposal(ctx, as(decider), proposal.ID, "")
	require.NoError(t, err)

	latest := publish("Secret name", "secret text", "secret", "secret task", exerciseModel.FlagCheck("ICE{two}"), newFile)
	exec(`UPDATE exercises SET draft_version_id = NULL WHERE id = $1`, module.ID)

	// The catalog: the page, the older cursor list, search, tag filters and tag suggestions.
	for label, filter := range map[string]exercise.ExercisesFilter{"page": page, "cursor": {}} {
		rows := list(organiser, filter).Exercises
		require.Len(t, rows, 1, label)
		require.Equal(t, "Accepted name", rows[0].Name, label)
		require.Equal(t, "accepted text", rows[0].Description, label)
		require.Equal(t, []string{"accepted"}, rows[0].Tags, label)
		if label == "page" {
			require.Equal(t, []string{"first task"}, rows[0].TaskNames)
		}
	}
	require.Empty(t, list(organiser, exercise.ExercisesFilter{Page: 1, Search: "secret"}).Exercises, "search")
	require.Empty(t, list(organiser, exercise.ExercisesFilter{Page: 1, TagsAll: []string{"secret"}}).Exercises, "tag filter")
	tags, err := uc.ListExerciseTags(ctx, as(organiser), "", 50)
	require.NoError(t, err)
	require.False(t, slices.ContainsFunc(tags, func(s exercise.ExerciseTagSuggestion) bool { return s.Tag == "secret" }), "tags %v", tags)

	// The card, the version it may open and the files.
	card, err := uc.GetExerciseFor(ctx, as(organiser), module.ID)
	require.NoError(t, err)
	require.Equal(t, "Accepted name", card.Name)
	require.Equal(t, "accepted text", card.Description)
	require.Equal(t, accepted, *card.PublishedVersionID)
	require.Nil(t, card.DraftVersionID)
	require.True(t, card.Permissions.CanUse)
	require.False(t, card.Permissions.CanEdit || card.Permissions.CanViewFlags || card.Permissions.CanPropose)
	published, err := uc.PublishedFor(ctx, as(organiser), module.ID)
	require.NoError(t, err)
	require.Equal(t, accepted, published)
	_, err = uc.AuthorizeExercise(ctx, as(organiser), module.ID, exercise.ActionReadPublished)
	require.NoError(t, err)
	_, err = uc.AuthorizeExercise(ctx, as(organiser), module.ID, exercise.ActionRead)
	require.Error(t, err, "no history, draft or export")
	_, err = uc.AuthorizeExercise(ctx, as(organiser), module.ID, exercise.ActionUsage)
	require.Error(t, err, "no usage and no statistics")
	require.NoError(t, uc.AuthorizeFileDownload(ctx, as(organiser), mediaModel.File{ID: oldFile}))
	require.Error(t, uc.AuthorizeFileDownload(ctx, as(organiser), mediaModel.File{ID: newFile}), "a file of the later version")
	_, err = uc.GetSharing(ctx, as(organiser), module.ID)
	require.Error(t, err)

	// The event side: the choice of modules, its tags and the version that may be attached.
	events := eventExerciseRepo.New(db.Queries)
	choices, err := events.Catalog(ctx, event.ID, eventExerciseRepo.CatalogFilter{ViewerID: organiser})
	require.NoError(t, err)
	require.Len(t, choices, 1)
	require.Equal(t, "Accepted name", choices[0].Name)
	require.Equal(t, accepted, choices[0].PublishedVersionID)
	require.Equal(t, []string{"first task"}, choices[0].TaskNames)
	found, err := events.Catalog(ctx, event.ID, eventExerciseRepo.CatalogFilter{ViewerID: organiser, Search: "secret"})
	require.NoError(t, err)
	require.Empty(t, found)
	choiceTags, err := events.CatalogTags(ctx, event.ID, organiser, "", 50)
	require.NoError(t, err)
	require.Len(t, choiceTags, 1)
	require.Equal(t, "accepted", choiceTags[0].Tag)
	version, directly, err := repo.VersionForEvent(ctx, module.ID, organiser, event.ID)
	require.NoError(t, err)
	require.False(t, directly)
	require.Equal(t, accepted, version)

	// Somebody who runs no event has nothing of it.
	require.Empty(t, list(outsider, page).Exercises)
	_, err = uc.AuthorizeExercise(ctx, as(outsider), module.ID, exercise.ActionReadPublished)
	require.Error(t, err)

	// «Усі заходи» is for who may choose modules for an event: looking at an event, or writing modules of one's own,
	// shows nothing of it.
	watcher, writer := person("watcher@test.test"), person("writer@test.test")
	exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_observer')`, event.ID, watcher)
	own, err := exerciseModel.NewExercise("My own", "of the writer", nil, writer, importJobT0)
	require.NoError(t, err)
	_, err = repo.Create(ctx, own)
	require.NoError(t, err)
	for _, other := range []uuid.UUID{watcher, writer} {
		for _, row := range list(other, page).Exercises {
			require.Equal(t, own.ID, row.ID, "a module of somebody else")
		}
		_, err = uc.AuthorizeExercise(ctx, as(other), module.ID, exercise.ActionReadPublished)
		require.Error(t, err)
	}

	// A module somebody connected and then left the platform: the update offered for it is the accepted version,
	// never the later one.
	offered := func() map[uuid.UUID]uuid.UUID {
		rows, err := db.Queries.ListEventExerciseDetails(ctx, event.ID)
		require.NoError(t, err)
		out := map[uuid.UUID]uuid.UUID{}
		for _, row := range rows {
			out[row.ExerciseID] = row.LatestVersionID
		}
		return out
	}
	_, err = db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{ID: uuid.Must(uuid.NewV7()), EventID: event.ID,
		ExerciseID: module.ID, ExerciseVersionID: accepted, Revision: 1, CreatedAt: importJobT0})
	require.NoError(t, err)
	require.Equal(t, accepted, offered()[module.ID], "a later version is offered of a module nobody answers for")

	// The author goes on in the same module and sees the latest; the line says the others are behind.
	require.Equal(t, "Secret name", list(author, page).Exercises[0].Name)
	published, err = uc.PublishedFor(ctx, as(author), module.ID)
	require.NoError(t, err)
	require.Equal(t, latest, published)
	sharing, err := uc.GetSharing(ctx, as(author), module.ID)
	require.NoError(t, err)
	require.True(t, sharing.AllEvents.Behind && sharing.CanPropose && sharing.CanTakeBack)
	require.EqualValues(t, 1, sharing.AllEvents.Version)
	require.EqualValues(t, 2, sharing.AllEvents.LatestNumber)

	// The next offer lists what changed, and a withdrawn one changes nothing.
	again, err := uc.ProposeExercise(ctx, as(author), module.ID, "")
	require.NoError(t, err)
	changes, err := uc.ProposalChanges(ctx, as(decider), again.ID)
	require.NoError(t, err)
	require.Equal(t, accepted, changes.Base.VersionID)
	require.Contains(t, changes.Card, "name")
	require.NotEmpty(t, changes.Tasks)
	_, err = uc.WithdrawProposal(ctx, as(author), again.ID)
	require.NoError(t, err)

	require.Error(t, uc.TakeBackFromAllEvents(ctx, as(organiser), module.ID, "because"), "neither the author nor who decides")
	require.Error(t, uc.TakeBackFromAllEvents(ctx, as(decider), module.ID, "  "), "who decides says why")
	notices := &closedNotices{}
	uc.SetProposalInbox(notices)
	require.NoError(t, uc.TakeBackFromAllEvents(ctx, as(decider), module.ID, "The image is broken."))
	require.Equal(t, accepted, offered()[module.ID], "taken back: nothing to update to")
	require.Equal(t, []string{"The image is broken."}, notices.reasons)
	require.Equal(t, []uuid.UUID{author}, notices.authors)
	require.Empty(t, list(organiser, page).Exercises)
	_, err = uc.AuthorizeExercise(ctx, as(organiser), module.ID, exercise.ActionReadPublished)
	require.Error(t, err)
	version, _, err = repo.VersionForEvent(ctx, module.ID, organiser, event.ID)
	require.NoError(t, err)
	require.Equal(t, uuid.Nil, version)
}
