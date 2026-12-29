package event_test

import (
	"context"
	"encoding/json"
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
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/eventself"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// participantSession is a signed-in participant.
type participantSession struct{ id uuid.UUID }

func (p participantSession) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = p.id
	return pass, nil
}
func (p participantSession) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: p.id, SessionID: p.id, Role: "user"}, nil
}
func (participantSession) SessionAlive(authUseCase.SessionPass) bool            { return true }
func (participantSession) ReissueCookie(authUseCase.SessionPass) (string, bool) { return "", false }
func (participantSession) SignOut(context.Context, uuid.UUID) error             { return nil }
func (participantSession) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error {
	return nil
}
func (participantSession) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

type boardRoute struct {
	eventself.IUseCase
	events *event.EventUseCase
}

func (b boardRoute) ListOwnBoard(ctx context.Context, eventID, userID uuid.UUID) (event.OwnBoardView, error) {
	return b.events.ListOwnBoard(ctx, eventID, userID)
}

func (b boardRoute) RequireTasksOpen(ctx context.Context, eventID, userID uuid.UUID) error {
	return b.events.RequireTasksOpen(ctx, eventID, userID)
}

// boardBody is the answer of the participant board route, through its real gate and its real mapping.
func (f *flagAttemptFixture) boardBody(t *testing.T) (string, []map[string]any) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	prot := protection.New(protection.Dependencies{UseCase: participantSession{id: f.captainID}, Config: auth, Rights: rightsRepo.New(f.db.Queries), Factors: rights.FactorsOff})
	router := gin.New()
	router.Use(response.WithErrorHandler)
	eventself.NewEventSelfAPIHandler(boardRoute{events: f.uc}, prot).Init(router.Group("api"), func(c *gin.Context) { c.Next() })
	req := httptest.NewRequest(http.MethodGet, "/api/events/"+f.eventID.String()+"/teams/challenges/mine", nil)
	req.Host = hosts.API
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	var out struct {
		Data struct{ BigTasks []map[string]any }
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &out))
	return w.Body.String(), out.Data.BigTasks
}

// The cover of a big task is chosen from its tags, name and description: none of it, and nothing drawn from it, leaves
// the server before the task is shown.
func TestBoardRoute_CoverOnlyOfAShownBigTask(t *testing.T) {
	ctx := context.Background()
	prepare := func(t *testing.T) *flagAttemptFixture {
		f := newFlagAttemptFixture(t)
		_, err := f.db.Pool.Exec(ctx, `UPDATE exercise_versions SET tags = ARRAY['secret-tag','ssh'], description = 'quiet description about docker'
			WHERE id = (SELECT exercise_version_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1))`, f.staticChallenge)
		require.NoError(t, err)
		return f
	}
	noLeak := func(t *testing.T, body string) {
		for _, hidden := range []string{"secret-tag", "quiet description", "ModuleID"} {
			require.NotContains(t, body, hidden)
		}
	}

	t.Run("open", func(t *testing.T) {
		f := prepare(t)
		body, tasks := f.boardBody(t)
		require.Len(t, tasks, 1)
		cover, ok := tasks[0]["Cover"].(map[string]any)
		require.True(t, ok, body)
		require.Len(t, cover, 2, "parts and seed, nothing else")
		require.Equal(t, []any{"terminal", "key"}, cover["Objects"].([]any)[:2])
		require.Len(t, cover["Seed"], 16)
		var module uuid.UUID
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT exercise_id FROM event_exercises WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge).Scan(&module))
		require.NotContains(t, body, module.String())
		noLeak(t, body)
	})
	for _, tc := range []struct {
		name  string
		shape func(t *testing.T, f *flagAttemptFixture)
		shown int
	}{
		{"not open yet", func(t *testing.T, f *flagAttemptFixture) {
			opens := time.Now().Add(time.Hour).UTC()
			f.setPlace(t, 1, &opens, nil, nil)
		}, 1},
		{"waits for the button", func(t *testing.T, f *flagAttemptFixture) { f.setPlace(t, 2, nil, nil, nil) }, 1},
		{"the event is over, the button never pressed", func(t *testing.T, f *flagAttemptFixture) {
			f.setPlace(t, 2, nil, nil, nil)
			f.shiftLifecycle(t, -2*time.Hour, -time.Minute)
		}, 0},
		{"removed from the event", func(t *testing.T, f *flagAttemptFixture) {
			_, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET status = 2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge)
			require.NoError(t, err)
		}, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := prepare(t)
			tc.shape(t, f)
			body, tasks := f.boardBody(t)
			require.Len(t, tasks, tc.shown, body)
			require.False(t, strings.Contains(body, `"Cover":`) || strings.Contains(body, `"Seed"`), body)
			noLeak(t, body)
		})
	}
}

func (participantSession) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
