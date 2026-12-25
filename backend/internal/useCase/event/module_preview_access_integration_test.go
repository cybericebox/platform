package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	preview "github.com/cybericebox/platform/backend/internal/model/participantPreview"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

type shownModule struct{ id, version, variant uuid.UUID }

func publishShownModule(t *testing.T, f *standFixture, value exerciseModel.Exercise, err error) shownModule {
	t.Helper()
	require.NoError(t, err)
	value, err = exerciseRepo.New(f.db.Queries).Create(context.Background(), value)
	require.NoError(t, err)
	return publishShownVersion(t, f, value.ID)
}

func publishShownVersion(t *testing.T, f *standFixture, id uuid.UUID) shownModule {
	t.Helper()
	ctx := context.Background()
	exercises := exerciseRepo.New(f.db.Queries)
	variant := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: []exerciseModel.Task{{ID: uuid.Must(uuid.NewV7()), Name: "Task",
		Description: []byte(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy, Key: "task", Check: exerciseModel.FlagCheck("ICE{shown}")}}}
	_, err := exercises.ForceUpsertDraft(ctx, id, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, time.Now(), uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, id, time.Now())
	require.NoError(t, err)
	stored, err := exercises.GetByID(ctx, id)
	require.NoError(t, err)
	return shownModule{id: id, version: stored.PublishedVersionID.UUID, variant: variant.ID}
}

// An organiser who was given no module sees exactly what the event pins: no other version, no relative of it, nothing
// of another event and nothing that was taken off the event. Both ways of showing a version keep to that.
func TestEventShowsOnlyThePinnedVersionToAnOrganiserWithoutAccess(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	now := time.Now()

	organiser := f.ownerID
	var moderator uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `INSERT INTO users (id, email, role, status, created_at, updated_at) VALUES (gen_random_uuid(), 'moderator@shown.test', 'user', 'active', now(), now()) RETURNING id`).Scan(&moderator))
	manager, err := eventManagerModel.New(f.eventID, moderator, eventManagerModel.RoleManager, now)
	require.NoError(t, err)
	_, err = eventManagerRepo.New(f.db.Queries).Upsert(ctx, manager)
	require.NoError(t, err)

	value, err := exerciseModel.NewExercise("Connected", "", nil, uuid.Nil, now)
	connected := publishShownModule(t, f, value, err)
	_, err = f.uc.AttachExercise(ctx, f.eventID, event.AttachExerciseInput{ExerciseVersionID: connected.version, VariantMode: eventExerciseModel.VariantModePerTeam}, organiser)
	require.NoError(t, err)

	value, err = exerciseModel.NewExercise("Private copy", "", nil, uuid.Nil, now)
	value.ForkedFromExerciseID = uuid.NullUUID{UUID: connected.id, Valid: true}
	relative := publishShownModule(t, f, value, err)

	other, err := eventModel.NewEvent("other", "Other", now.Add(-time.Hour), time.Time{}, organiser, now)
	require.NoError(t, err)
	other, err = eventRepo.New(f.db.Queries).Create(ctx, other)
	require.NoError(t, err)
	value, err = exerciseModel.NewEventExercise("Other event's", "", nil, other.ID, uuid.Nil, now)
	value.ForkedFromExerciseID = uuid.NullUUID{UUID: connected.id, Valid: true}
	foreign := publishShownModule(t, f, value, err)

	value, err = exerciseModel.NewExercise("Detached", "", nil, uuid.Nil, now)
	detached := publishShownModule(t, f, value, err)
	link, err := f.uc.AttachExercise(ctx, f.eventID, event.AttachExerciseInput{ExerciseVersionID: detached.version, VariantMode: eventExerciseModel.VariantModePerTeam}, organiser)
	require.NoError(t, err)
	require.NoError(t, f.uc.DetachEventExercise(ctx, f.eventID, link.ID, true, organiser))

	as := rbac.ContextWithCurrentUserSession(withAnyStaff(ctx, f.eventID), rbac.Claims{UserID: moderator, Role: rbac.RoleUser})
	both := func(module shownModule) (error, error) {
		_, shownErr := f.uc.GetPublishedExercisePreviewForEvent(as, f.eventID, module.version, 0)
		_, previewErr := f.uc.PutPreviewSettings(as, f.eventID, moderator, event.PreviewSettingsInput{
			Selections: []event.PreviewSelection{{ExerciseVersionID: module.version, VariantID: module.variant}}})
		return shownErr, previewErr
	}
	shownErr, previewErr := both(connected)
	require.NoError(t, shownErr)
	require.NoError(t, previewErr)
	_, err = f.uc.PutPreviewSettings(as, f.eventID, moderator, event.PreviewSettingsInput{Inherit: true})
	require.NoError(t, err)
	// A newer version of the module is published: the event still shows the one it pins, and not the new one.
	newer := publishShownVersion(t, f, connected.id)
	_, err = f.uc.GetPublishedExercisePreviewForEvent(as, f.eventID, connected.version, 0)
	require.NoError(t, err)

	for name, module := range map[string]shownModule{"another version": newer, "a fork": relative, "another event's": foreign, "detached": detached} {
		shownErr, previewErr = both(module)
		require.Error(t, shownErr, name)
		require.ErrorIs(t, previewErr, preview.ErrUnavailable.Err(), name)
	}

	// A task chosen by who had the access stays shown to the others, exactly it: neither another task may be added nor
	// the chosen one changed to another version of its module.
	value, err = exerciseModel.NewExercise("Chosen", "", nil, uuid.Nil, now)
	chosen := publishShownModule(t, f, value, err)
	value, err = exerciseModel.NewExercise("Not chosen", "", nil, uuid.Nil, now)
	other2 := publishShownModule(t, f, value, err)
	save := func(by uuid.UUID, modules ...shownModule) (event.PreviewSettings, error) {
		in := event.PreviewSettingsInput{}
		for _, m := range modules {
			in.Selections = append(in.Selections, event.PreviewSelection{ExerciseVersionID: m.version, VariantID: m.variant})
		}
		ctx := rbac.ContextWithCurrentUserSession(withAnyStaff(context.Background(), f.eventID), rbac.Claims{UserID: by, Role: rbac.RoleUser})
		return f.uc.PutPreviewSettings(ctx, f.eventID, by, in)
	}
	_, err = save(organiser, chosen)
	require.NoError(t, err)
	view, err := f.uc.GetPreviewSettings(as, f.eventID, moderator)
	require.NoError(t, err)
	require.Len(t, view.Selections, 1)
	view, err = save(moderator, chosen)
	require.NoError(t, err)
	require.Len(t, view.Selections, 1)
	_, err = save(moderator, chosen, other2)
	require.ErrorIs(t, err, preview.ErrUnavailable.Err())
	newerChosen := publishShownVersion(t, f, chosen.id)
	_, err = save(moderator, newerChosen)
	require.ErrorIs(t, err, preview.ErrUnavailable.Err())
}
