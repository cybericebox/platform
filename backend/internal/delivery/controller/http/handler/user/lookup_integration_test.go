package user_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	userHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/user"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

type lookupSession struct{ id uuid.UUID }

func (s lookupSession) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = s.id
	return pass, nil
}
func (s lookupSession) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: s.id, SessionID: s.id, Role: "user"}, nil
}
func (lookupSession) SessionAlive(authUseCase.SessionPass) bool                        { return true }
func (lookupSession) ReissueCookie(authUseCase.SessionPass) (string, bool)             { return "", false }
func (lookupSession) SignOut(context.Context, uuid.UUID) error                         { return nil }
func (lookupSession) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error { return nil }
func (lookupSession) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
func (lookupSession) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

// lookupUC serves the handler with the real search; the other user routes stay unimplemented.
type lookupUC struct {
	userHandler.IUseCase
	uc *authUseCase.AuthUseCase
}

func (l lookupUC) LookupPeople(ctx context.Context, text string) ([]authUseCase.PersonHint, error) {
	return l.uc.LookupPeople(ctx, text)
}

func TestPeopleLookup(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	person := func(first, last, email, status string) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		_, err := db.Pool.Exec(ctx, `INSERT INTO users (id, email, first_name, last_name, role, status, email_confirmed, last_seen, created_at)
VALUES ($1, $2, $3, $4, 'user', $5, true, now(), now())`, id, email, first, last, status)
		require.NoError(t, err)
		return id
	}
	plain := person("Plain", "Caller", "plain@look.test", "active")
	grouper := person("Group", "Manager", "groups@look.test", "active")
	admin := person("Full", "Access", "root@look.test", "active")
	testhelpers.GiveRole(t, db, admin, rights.RoleFullAccess)
	olena := person("Olena", "Koval", "olena.koval@look.test", "active")
	person("Mykola", "Olenych", "my@look.test", "active")
	person("Solena", "Bond", "solena@look.test", "active")
	person("Olena", "Blocked", "blocked@look.test", "blocked")
	person("Olena", "Invited", "invited@look.test", "incomplete")
	gone := person("Olena", "Gone", "gone@look.test", "active")
	_, err := db.Pool.Exec(ctx, `UPDATE users SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)
	for i := range 12 {
		person("Many", "Person"+strconv.Itoa(i), "many"+strconv.Itoa(i)+"@look.test", "active")
	}
	// An event manager holds event.staff.grant at one event only.
	eventID := uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	value, err := eventModel.NewEvent("look", "Look", now, now.Add(24*time.Hour), admin, now)
	require.NoError(t, err)
	value.ID = eventID
	_, err = eventRepo.New(db.Queries).Create(ctx, value)
	require.NoError(t, err)
	_, err = db.Pool.Exec(ctx, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, eventID, grouper)
	require.NoError(t, err)

	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	uc := authUseCase.NewAuthUseCase(authUseCase.Dependencies{Repo: db.Queries})
	call := func(as uuid.UUID, q string) (int, []map[string]any, http.Header) {
		prot := protection.New(protection.Dependencies{UseCase: lookupSession{id: as}, Config: config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts},
			Rights: rightsRepo.New(db.Queries), Factors: rights.FactorsOff})
		router := gin.New()
		router.ContextWithFallback = true
		router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
		userHandler.NewUserAPIHandler(lookupUC{uc: uc}, prot).Init(router.Group("api"))
		req := httptest.NewRequest(http.MethodGet, "/api/people/lookup?q="+url.QueryEscape(q), nil)
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		var body struct {
			Data struct{ Items []map[string]any }
		}
		_ = json.Unmarshal(w.Body.Bytes(), &body)
		return w.Code, body.Data.Items, w.Header()
	}
	names := func(items []map[string]any) []string {
		out := []string{}
		for _, item := range items {
			out = append(out, item["FirstName"].(string)+" "+item["LastName"].(string))
		}
		return out
	}

	code, _, _ := call(plain, "olena")
	require.Equal(t, http.StatusForbidden, code, "no right that names a person")

	code, items, header := call(grouper, "  oLEn ")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, []string{"Mykola Olenych", "Olena Koval", "Solena Bond"}, names(items), "names that start with the text first; only active accounts")
	require.Equal(t, "private, no-store", header.Get("Cache-Control"))
	require.Equal(t, "ol…@look.test", items[1]["EmailHint"])
	require.Equal(t, "…@look.test", items[0]["EmailHint"], "a short local part is hidden whole")
	require.Equal(t, olena.String(), items[1]["ID"])

	_, items, _ = call(grouper, "olena kov")
	require.Equal(t, []string{"Olena Koval"}, names(items), "first and last name together")
	_, items, _ = call(grouper, "olena.koval@")
	require.Empty(t, items, "a part of an address finds nobody")
	_, items, _ = call(grouper, "OLENA.koval@look.test")
	require.Equal(t, []string{"Olena Koval"}, names(items))
	require.Equal(t, "olena.koval@look.test", items[0]["EmailHint"], "who typed the address sees it")
	_, items, _ = call(grouper, "%%")
	require.Empty(t, items, "a wildcard is plain text")
	_, items, _ = call(grouper, "many")
	require.Len(t, items, 10)

	_, items, _ = call(admin, "koval")
	require.Equal(t, "olena.koval@look.test", items[0]["EmailHint"], "users.personal sees addresses")

	for _, bad := range []string{"", " a ", string(make([]rune, 101))} {
		code, _, _ = call(grouper, bad)
		require.Equal(t, http.StatusBadRequest, code, "%q", bad)
	}
}
