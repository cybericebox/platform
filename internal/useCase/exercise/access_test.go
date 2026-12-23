package exercise_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/backend/internal/delivery/repository/postgres/mocks"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/backend/internal/model/media"
	exercise "github.com/cybericebox/backend/internal/useCase/exercise"
)

// TestAuthorizeExercise: the right of the action on the module decides; a role at the owner event reaches the modules of
// the event, and a published catalog module that is available is read (published only) without a right.
func TestAuthorizeExercise(t *testing.T) {
	eventID, exerciseID := rightsEvent, uuid.Must(uuid.NewV7())
	eventRow := postgres.Exercise{ID: exerciseID, Scope: 1, OwnerEventID: uuid.NullUUID{UUID: eventID, Valid: true}}
	catalogRow := postgres.Exercise{ID: exerciseID}
	full := rightsCase{role: rights.RoleFullAccess}
	observer := rightsCase{role: rights.RoleObserver}
	manager := rightsCase{role: rights.RoleEventManager, at: eventID}
	viewer := rightsCase{role: rights.RoleEventObserver, at: eventID}
	nobody := rightsCase{}
	forbidden := exerciseModel.ErrExerciseForbidden.Err()
	for _, tc := range []struct {
		name      string
		who       rightsCase
		row       postgres.Exercise
		readable  *bool
		action    exercise.Action
		wantErr   error
		wantFull  bool
		wantFlags bool
	}{
		{name: "full access publishes anything", who: full, row: catalogRow, action: exercise.ActionPublish, wantFull: true, wantFlags: true},
		{name: "the observer reads without flags", who: observer, row: catalogRow, action: exercise.ActionRead, wantFull: true},
		{name: "the observer changes nothing", who: observer, row: catalogRow, action: exercise.ActionWrite, wantErr: forbidden},
		{name: "a manager publishes a module of the event", who: manager, row: eventRow, action: exercise.ActionPublish, wantFull: true, wantFlags: true},
		{name: "an observer of the event cannot edit", who: viewer, row: eventRow, action: exercise.ActionWrite, wantErr: forbidden},
		{name: "nobody reads a module of an event", who: nobody, row: eventRow, action: exercise.ActionReadPublished, wantErr: forbidden},
		{name: "an available catalog module is read, published only", who: nobody, row: catalogRow, readable: ptr(true), action: exercise.ActionReadPublished},
		{name: "an unavailable catalog module", who: nobody, row: catalogRow, readable: ptr(false), action: exercise.ActionReadPublished, wantErr: forbidden},
		{name: "a manager of an event never edits the catalog", who: manager, row: catalogRow, action: exercise.ActionWrite, wantErr: forbidden},
		{name: "a manager of an event never reads catalog history", who: manager, row: catalogRow, action: exercise.ActionRead, wantErr: forbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			uc, q := rightsUseCase(t, tc.who)
			actor := uuid.Must(uuid.NewV7())
			q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(tc.row, nil)
			if tc.readable != nil {
				q.EXPECT().IsExerciseReadableBy(gomock.Any(), postgres.IsExerciseReadableByParams{ExerciseID: exerciseID, ViewerID: actor}).Return(*tc.readable, nil)
			}
			access, err := uc.AuthorizeExercise(context.Background(), exercise.Actor{UserID: actor}, exerciseID, tc.action)
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("want %v, got %v", tc.wantErr, err)
				}
				return
			}
			if err != nil || access.Full != tc.wantFull || access.Flags != tc.wantFlags {
				t.Fatalf("access=%+v err=%v", access, err)
			}
		})
	}
}

func ptr[T any](v T) *T { return &v }

// TestSetExerciseAccess_NoneClearsSelection: "unavailable to anyone" writes
// access level 3 and drops any selected events (no insert).
func TestSetExerciseAccess_NoneClearsSelection(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()})
	exerciseID := uuid.Must(uuid.NewV7())
	row := postgres.Exercise{ID: exerciseID, AccessLevel: 1}
	q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(row, nil).MinTimes(1)
	q.EXPECT().UpdateExercise(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.UpdateExerciseParams) (int64, error) {
		if arg.AccessLevel != int16(exerciseModel.AccessNone) {
			t.Fatalf("written access level = %d", arg.AccessLevel)
		}
		row.AccessLevel = arg.AccessLevel
		return 1, nil
	})
	q.EXPECT().DeleteExerciseEventAccess(gomock.Any(), exerciseID).Return(nil)
	q.EXPECT().ListExerciseCardExtras(gomock.Any(), gomock.Any()).Return(nil, nil)
	q.EXPECT().ListVisibleVariantDevices(gomock.Any(), gomock.Any()).Return(nil, nil)

	view, err := uc.SetExerciseAccess(context.Background(), exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, exerciseID,
		exercise.SetAccessInput{AccessLevel: exerciseModel.AccessNone, EventIDs: []uuid.UUID{uuid.Must(uuid.NewV7())}})
	if err != nil || view.AccessLevel != "none" || len(view.AccessEvents) != 0 {
		t.Fatalf("view=%+v err=%v", view.ExerciseScopeView, err)
	}
}

// M10: exercises.read (admin, admin_viewer) is not a licence for any media
// id. The media table also holds participants' answer files and avatars.
func TestAuthorizeFileDownload_AdminsReadOnlyExerciseFiles(t *testing.T) {
	ctx := context.Background()
	fileID, uploader := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	file := mediaModel.File{ID: fileID, CreatedBy: uuid.NullUUID{UUID: uploader, Valid: true}}
	referenced := func(q *postgresMocks.MockQuerier, ids ...uuid.UUID) {
		q.EXPECT().ListFileExerciseIDs(gomock.Any(), postgres.ListFileExerciseIDsParams{FileID: fileID, RefType: mediaModel.RefTypeExerciseVersion}).Return(ids, nil).AnyTimes()
	}
	newUCFor := func(t *testing.T) (*exercise.ExerciseUseCase, *postgresMocks.MockQuerier) {
		q := postgresMocks.NewMockQuerier(gomock.NewController(t))
		return exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()}), q
	}

	t.Run("admin_viewer: an answer file no exercise references", func(t *testing.T) {
		uc, q := newUCFor(t)
		referenced(q) // no exercise version references it
		err := uc.AuthorizeFileDownload(ctx, exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, file)
		if !errors.Is(err, mediaModel.ErrFileNotFound.Err()) {
			t.Fatalf("an unreferenced media file must not be served to a read-only admin: %v", err)
		}
	})
	t.Run("admin: the same", func(t *testing.T) {
		uc, q := newUCFor(t)
		referenced(q)
		if err := uc.AuthorizeFileDownload(ctx, exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, file); !errors.Is(err, mediaModel.ErrFileNotFound.Err()) {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("an exercise's file is readable by admins", func(t *testing.T) {
		uc, q := newUCFor(t)
		module := uuid.Must(uuid.NewV7())
		referenced(q, module)
		q.EXPECT().GetExerciseByID(gomock.Any(), module).Return(postgres.Exercise{ID: module}, nil)
		if err := uc.AuthorizeFileDownload(ctx, exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, file); err != nil {
			t.Fatalf("an exercise file must stay readable: %v", err)
		}
	})
	t.Run("the uploader reads their pending upload", func(t *testing.T) {
		uc, _ := newUCFor(t)
		if err := uc.AuthorizeFileDownload(ctx, exercise.Actor{UserID: uploader}, file); err != nil {
			t.Fatalf("uploader: %v", err)
		}
	})
}

// WithoutFlags takes every answer value out of a copy; the original keeps them.
func TestWithoutFlags(t *testing.T) {
	v := exercise.VersionView{Variants: []exerciseModel.Variant{
		{
			Tasks: []exerciseModel.Task{
				{Check: exerciseModel.FlagCheck("a")},
				{Check: exerciseModel.FlagCheck("b", "c")},
			},
		},
		{Tasks: []exerciseModel.Task{{Check: exerciseModel.FlagCheck("d")}}},
	}}
	out := exercise.WithoutFlags(v)
	for _, variant := range out.Variants {
		for _, task := range variant.Tasks {
			if task.Check.AnswerValues() != nil || task.Check.Answer == nil {
				t.Fatalf("flag left: %+v", task)
			}
		}
	}
	if v.Variants[0].Tasks[0].Check.AnswerValues()[0] != "a" ||
		v.Variants[1].Tasks[0].Check.AnswerValues()[0] != "d" {
		t.Fatalf("copy %+v original %+v", out, v)
	}
}

// WithoutNotes blanks the exercise note and every variant note in a copy; the original keeps them.
func TestWithoutNotes(t *testing.T) {
	v := exercise.VersionView{
		AdminNote: "admin",
		Variants:  []exerciseModel.Variant{{Note: "first"}, {Note: "second"}},
	}
	out := exercise.WithoutNotes(v)
	if out.AdminNote != "" || out.Variants[0].Note != "" || out.Variants[1].Note != "" {
		t.Fatalf("notes left: %+v", out)
	}
	if v.AdminNote != "admin" || v.Variants[0].Note != "first" || v.Variants[1].Note != "second" {
		t.Fatalf("original changed: %+v", v)
	}
}

// The opponents are author content for the Academy: a reader without full access never gets them, and the original view
// keeps them.
func TestWithoutNotesAlsoTakesTheOpponentsOut(t *testing.T) {
	opponents := []exerciseModel.Opponent{{Role: exerciseModel.OpponentAttack, Band: 3, Goal: []string{"root"}, Brief: "secret brief"}}
	v := exercise.VersionView{Variants: []exerciseModel.Variant{{Opponents: opponents}, {}}}
	out := exercise.WithoutNotes(exercise.WithoutFlags(v))
	for i, variant := range out.Variants {
		if variant.Opponents != nil {
			t.Fatalf("variant %d still has opponents: %+v", i, variant.Opponents)
		}
	}
	if len(v.Variants[0].Opponents) != 1 || v.Variants[0].Opponents[0].Brief != "secret brief" {
		t.Fatalf("original changed: %+v", v.Variants[0].Opponents)
	}
}
