package exercise_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The catalog rights per ready role: who may create, import and export where. "other event" is a role held at an event
// that owns neither the module nor the request.
type rightsCase struct {
	name string
	// role is a ready role, "" for a person with none; at is where it is held: everything, rightsEvent or otherEvent.
	role string
	at   uuid.UUID
}

var (
	rightsEvent = uuid.FromStringOrNil("01900000-0000-7000-8000-00000000e001")
	otherEvent  = uuid.FromStringOrNil("01900000-0000-7000-8000-00000000e002")
)

func rightsCases() []rightsCase {
	return []rightsCase{
		{name: "full access", role: rights.RoleFullAccess},
		{name: "administrator", role: rights.RoleAdministrator},
		{name: "observer", role: rights.RoleObserver},
		{name: "event owner", role: rights.RoleEventOwner, at: rightsEvent},
		{name: "event manager", role: rights.RoleEventManager, at: rightsEvent},
		{name: "event moderator", role: rights.RoleEventModerator, at: rightsEvent},
		{name: "event observer", role: rights.RoleEventObserver, at: rightsEvent},
		{name: "manager of another event", role: rights.RoleEventManager, at: otherEvent},
		{name: "no role"},
	}
}

type caseRights rightsCase

func (c caseRights) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	for _, ready := range rights.ReadyRoles() {
		if ready.Key != c.role {
			continue
		}
		grant := rights.Grant{Role: ready.Key, Full: ready.Builtin, Rights: ready.Rights}
		if c.at == uuid.Nil {
			return rights.Grants{All: []rights.Grant{grant}}, nil
		}
		return rights.Grants{Events: map[uuid.UUID][]rights.Grant{c.at: {grant}}}, nil
	}
	return rights.Grants{}, nil
}

func rightsUseCase(t *testing.T, tc rightsCase) (*exercise.ExerciseUseCase, *postgresMocks.MockQuerier) {
	t.Helper()
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListExerciseEventsByIDs(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, ids []uuid.UUID) ([]postgres.ListExerciseEventsByIDsRow, error) {
		out := make([]postgres.ListExerciseEventsByIDsRow, len(ids))
		for i, id := range ids {
			out[i] = postgres.ListExerciseEventsByIDsRow{ID: id}
		}
		return out, nil
	}).AnyTimes()
	q.EXPECT().GetEventInfrastructureAllowed(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	checker := rights.NewChecker(caseRights(tc), rights.FactorsOff, nil)
	return exercise.NewExerciseUseCase(exercise.Dependencies{Rights: checker, Repo: q, Media: newFakeMedia()}), q
}

func allowed(err error) string {
	switch {
	case err == nil:
		return "allow"
	case errors.Is(err, exerciseModel.ErrExerciseForbidden.Err()):
		return "deny"
	default:
		return "error: " + err.Error()
	}
}

// TestAuthorizeImport_PerRole: the catalog takes imports from exercises.write only (super_admin, admin); an
// event from exercises.write or its owner/manager. Viewers, managers of other events and plain users import nowhere.
func TestAuthorizeImport_PerRole(t *testing.T) {
	want := map[string][2]string{ // [catalog, rightsEvent]
		"full access": {"allow", "allow"}, "administrator": {"allow", "allow"}, "observer": {"deny", "deny"},
		"event owner": {"deny", "allow"}, "event manager": {"deny", "allow"}, "event moderator": {"deny", "allow"},
		"event observer": {"deny", "deny"}, "manager of another event": {"deny", "deny"}, "no role": {"deny", "deny"},
	}
	for _, tc := range rightsCases() {
		t.Run(tc.name, func(t *testing.T) {
			userID := uuid.Must(uuid.NewV7())
			uc, _ := rightsUseCase(t, tc)
			actor := exercise.Actor{UserID: userID}
			event := rightsEvent
			got := [2]string{allowed(uc.AuthorizeImport(context.Background(), actor, nil)), allowed(uc.AuthorizeImport(context.Background(), actor, &event))}
			if got != want[tc.name] {
				t.Fatalf("import [catalog, event] = %v, want %v", got, want[tc.name])
			}
		})
	}
}

// TestRequireAuthor_PerRole: the target-free import routes (the example, the upload of an archive) are for
// whoever may import somewhere.
func TestRequireAuthor_PerRole(t *testing.T) {
	want := map[string]string{
		"full access": "allow", "administrator": "allow", "observer": "deny", "event owner": "allow", "event manager": "allow",
		"event moderator": "allow", "event observer": "deny", "manager of another event": "allow", "no role": "deny",
	}
	for _, tc := range rightsCases() {
		t.Run(tc.name, func(t *testing.T) {
			userID := uuid.Must(uuid.NewV7())
			uc, _ := rightsUseCase(t, tc)
			if got := allowed(uc.RequireAuthor(context.Background(), exercise.Actor{UserID: userID})); got != want[tc.name] {
				t.Fatalf("got %s, want %s", got, want[tc.name])
			}
		})
	}
}

// TestAuthorizeExport_PerRole: only full access exports any task (the administrator exports what they were given); an owner/manager only the tasks of their
// event — never a catalog task (even one attached to their event), never another event's task; viewers nothing.
// One task outside the scope refuses the whole selection.
func TestAuthorizeExport_PerRole(t *testing.T) {
	own := postgres.Exercise{ID: uuid.Must(uuid.NewV7()), Scope: 1, OwnerEventID: uuid.NullUUID{UUID: rightsEvent, Valid: true}}
	foreign := postgres.Exercise{ID: uuid.Must(uuid.NewV7()), Scope: 1, OwnerEventID: uuid.NullUUID{UUID: otherEvent, Valid: true}}
	catalog := postgres.Exercise{ID: uuid.Must(uuid.NewV7()), Scope: 0}
	want := map[string][4]string{ // [own event module, another event's module, catalog module, own + catalog]
		"full access": {"allow", "allow", "allow", "allow"}, "administrator": {"deny", "deny", "deny", "deny"},
		"observer": {"deny", "deny", "deny", "deny"}, "event owner": {"allow", "deny", "deny", "deny"},
		"event manager": {"allow", "deny", "deny", "deny"}, "event moderator": {"allow", "deny", "deny", "deny"},
		"event observer": {"deny", "deny", "deny", "deny"}, "manager of another event": {"deny", "allow", "deny", "deny"},
		"no role": {"deny", "deny", "deny", "deny"},
	}
	for _, tc := range rightsCases() {
		t.Run(tc.name, func(t *testing.T) {
			userID := uuid.Must(uuid.NewV7())
			uc, q := rightsUseCase(t, tc)
			for _, row := range []postgres.Exercise{own, foreign, catalog} {
				q.EXPECT().GetExerciseByID(gomock.Any(), row.ID).Return(row, nil).AnyTimes()
			}
			actor := exercise.Actor{UserID: userID}
			export := func(ids ...uuid.UUID) string {
				return allowed(uc.AuthorizeExport(context.Background(), actor, ids))
			}
			got := [4]string{export(own.ID), export(foreign.ID), export(catalog.ID), export(own.ID, catalog.ID)}
			if got != want[tc.name] {
				t.Fatalf("export = %v, want %v", got, want[tc.name])
			}
		})
	}
}

// TestAuthorizeExport_MissingTask: an unknown id is not found (nothing exported).
func TestAuthorizeExport_MissingTask(t *testing.T) {
	userID, missing := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	uc, q := rightsUseCase(t, rightsCase{role: rights.RoleEventManager, at: rightsEvent})
	q.EXPECT().GetExerciseByID(gomock.Any(), missing).Return(postgres.Exercise{}, pgx.ErrNoRows)
	err := uc.AuthorizeExport(context.Background(), exercise.Actor{UserID: userID}, []uuid.UUID{missing})
	if !errors.Is(err, exerciseModel.ErrExerciseNotFound.Err()) {
		t.Fatalf("got %v", err)
	}
}

// TestGetAccessSummary_ImportExportPerRole: the app shows import and export to who may use them somewhere.
func TestGetAccessSummary_ImportExportPerRole(t *testing.T) {
	want := map[string][3]bool{ // [CanCreateCatalog, CanImport, CanExport]
		"full access": {true, true, true}, "administrator": {true, true, false}, "observer": {false, false, false},
		"event owner": {false, true, true}, "event manager": {false, true, true}, "event moderator": {false, true, true},
		"event observer": {false, false, false}, "manager of another event": {false, true, true}, "no role": {false, false, false},
	}
	for _, tc := range rightsCases() {
		t.Run(tc.name, func(t *testing.T) {
			userID := uuid.Must(uuid.NewV7())
			uc, _ := rightsUseCase(t, tc)
			summary, err := uc.GetAccessSummary(context.Background(), exercise.Actor{UserID: userID})
			if err != nil {
				t.Fatal(err)
			}
			if got := [3]bool{summary.CanCreateCatalog, summary.CanImport, summary.CanExport}; got != want[tc.name] {
				t.Fatalf("summary %v, want %v", got, want[tc.name])
			}
		})
	}
}

// An event asked for by its id is listed for who may create modules there, so a platform administrator who came from
// it makes a module of that event; somebody else gets nothing by asking.
func TestGetAccessSummary_AskedEvent(t *testing.T) {
	for _, tc := range rightsCases() {
		if tc.name != "full access" && tc.name != "no role" {
			continue
		}
		t.Run(tc.name, func(t *testing.T) {
			uc, _ := rightsUseCase(t, tc)
			summary, err := uc.GetAccessSummary(context.Background(), exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, rightsEvent)
			if err != nil {
				t.Fatal(err)
			}
			listed := len(summary.Events) == 1 && summary.Events[0].ID == rightsEvent && summary.Events[0].CanWrite
			if listed != (tc.name == "full access") {
				t.Fatalf("events = %+v", summary.Events)
			}
		})
	}
}

// TestListPermissions_ExportPerRow: in the table a moderator may select for export only the tasks of their event.
func TestListPermissions_ExportPerRow(t *testing.T) {
	userID := uuid.Must(uuid.NewV7())
	uc, q := rightsUseCase(t, rightsCase{role: rights.RoleEventManager, at: rightsEvent})
	own := postgres.Exercise{ID: uuid.Must(uuid.NewV7()), Scope: 1, OwnerEventID: uuid.NullUUID{UUID: rightsEvent, Valid: true}}
	catalog := postgres.Exercise{ID: uuid.Must(uuid.NewV7()), PublishedVersionID: uuid.NullUUID{UUID: uuid.Must(uuid.NewV7()), Valid: true}}
	q.EXPECT().GetExerciseByID(gomock.Any(), gomock.Any()).Return(own, nil).AnyTimes()
	q.EXPECT().ListExercisesPage(gomock.Any(), gomock.Any()).Return([]postgres.ListExercisesPageRow{{Exercise: own, Status: "none"}, {Exercise: catalog, Status: "published"}}, nil)
	q.EXPECT().CountExercisesPage(gomock.Any(), gomock.Any()).Return(int64(2), nil)
	q.EXPECT().ListExerciseCardExtras(gomock.Any(), gomock.Any()).Return(nil, nil)
	q.EXPECT().ListVisibleVariantDevices(gomock.Any(), gomock.Any()).Return(nil, nil)
	res, err := uc.ListExercisesFor(context.Background(), exercise.Actor{UserID: userID}, exercise.ExercisesFilter{Page: 1})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Exercises[0].Permissions.CanExport || res.Exercises[1].Permissions.CanExport {
		t.Fatalf("own event task exportable, catalog task not: %+v / %+v", res.Exercises[0].Permissions, res.Exercises[1].Permissions)
	}
}
