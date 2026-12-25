package event_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	eventHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/event"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// copyRoutes serves the two event routes that copy modules with the real use case.
type copyRoutes struct {
	eventHandler.IUseCase
	uc *event.EventUseCase
}

func (r copyRoutes) GetEvent(ctx context.Context, id uuid.UUID) (event.EventView, error) {
	return r.uc.GetEvent(ctx, id)
}

func (r copyRoutes) CreateEvent(ctx context.Context, in event.CreateEventInput) (event.EventView, error) {
	return r.uc.CreateEvent(ctx, in)
}

func (r copyRoutes) ForkEventExercise(ctx context.Context, eventID, eventExerciseID, by uuid.UUID, recreateStands bool) (event.EventExerciseView, error) {
	return r.uc.ForkEventExercise(ctx, eventID, eventExerciseID, by, recreateStands)
}

// session is a live session of one person.
type session struct{ id uuid.UUID }

func (s session) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = s.id
	return pass, nil
}
func (s session) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: s.id, SessionID: s.id, Role: "user"}, nil
}
func (session) SessionAlive(authUseCase.SessionPass) bool                        { return true }
func (session) ReissueCookie(authUseCase.SessionPass) (string, bool)             { return "", false }
func (session) SignOut(context.Context, uuid.UUID) error                         { return nil }
func (session) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error { return nil }
func (session) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

func postAs(t *testing.T, f *standFixture, person uuid.UUID, path, body string) (int, string) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	prot := protection.New(protection.Dependencies{UseCase: session{id: person}, Config: auth, Rights: rightsRepo.New(f.db.Queries), Factors: rights.FactorsOff})
	router := gin.New()
	router.ContextWithFallback = true
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	eventHandler.NewEventAPIHandler(copyRoutes{uc: f.uc}, prot).Init(router.Group("api"))
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Host = hosts.API
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w.Code, w.Body.String()
}

// An administrator and the owner of the catalog put into an event no copy of a module they were not given, neither by
// copying it for the event nor by copying an event that holds such a copy. The author and whoever has full access may.
func TestCopiesOfAModuleForEventsNeedTheRightOnThatModule(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	now := time.Now()
	value, err := exerciseModel.NewExercise("Catalog module", "", nil, uuid.Nil, now)
	module := publishShownModule(t, f, value, err)
	attached, err := f.uc.AttachExercise(ctx, f.eventID, event.AttachExerciseInput{ExerciseVersionID: module.version, VariantMode: eventExerciseModel.VariantModePerTeam}, f.ownerID)
	require.NoError(t, err)

	person := func(email string, roles ...string) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		_, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(id, email, now))
		require.NoError(t, err)
		_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, id)
		require.NoError(t, err)
		for _, role := range roles {
			testhelpers.GiveRole(t, f.db, id, role)
		}
		return id
	}
	organiser := func(id uuid.UUID) uuid.UUID {
		_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, f.eventID, id)
		require.NoError(t, err)
		return id
	}
	admin := person("admin@copy.test", "admin")
	manager := organiser(person("catalog@copy.test", "catalog_manager"))
	author := person("author@copy.test", "admin")
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_owner')`, module.id, author)
	require.NoError(t, err)

	fork := "/api/events/" + f.eventID.String() + "/manage/exercises/" + attached.ID.String() + "/fork"
	for _, id := range []uuid.UUID{admin, manager, organiser(person("organiser@copy.test"))} {
		code, body := postAs(t, f, id, fork, `{}`)
		require.Equal(t, http.StatusForbidden, code, body)
	}
	// The author of the module needs no role at the event beyond changing its tasks.
	code, body := postAs(t, f, author, fork, `{}`)
	require.Equal(t, http.StatusOK, code, body)

	// The event now holds a copy of the module: copying the event copies it again.
	f.uc.SetHeadAppointer(func(context.Context, event.IRepository, uuid.UUID, uuid.UUID, string) (event.AfterCommit, error) {
		return nil, nil
	})
	create := func(tag string) string {
		return `{"Tag":"` + tag + `","Name":"` + tag + `","AvailableFrom":"` + now.Add(time.Hour).Format(time.RFC3339) + `","InfrastructureAllowed":true,"HeadEmail":"head@copy.test","CopyFromEventID":"` + f.eventID.String() + `"}`
	}
	// Everybody may use the other modules of the fixture, so only the copy stands between them and the copied event.
	second := organiser(person("second-admin@copy.test", "admin"))
	for _, id := range []uuid.UUID{admin, second, author} {
		mustUseEveryModule(t, f.db, id)
	}
	code, body = postAs(t, f, second, "/api/events", create("refused"))
	require.Equal(t, http.StatusForbidden, code, body)
	require.Contains(t, body, `"modules":["Catalog module"]`)
	// Without a role at the event there is no such event, whatever is held on everything.
	viewer := person("viewer@copy.test", "admin", "admin_viewer")
	for i, id := range []uuid.UUID{admin, viewer} {
		code, body = postAs(t, f, id, "/api/events", create([]string{"hidden", "hidden-too"}[i]))
		require.Equal(t, http.StatusNotFound, code, body)
		require.NotContains(t, body, "Catalog module")
	}
	for i, id := range []uuid.UUID{organiser(author), person("root@copy.test", "super_admin")} {
		code, body = postAs(t, f, id, "/api/events", create([]string{"by-author", "by-root"}[i]))
		require.Equal(t, http.StatusOK, code, body)
	}
}

func (session) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
