package event_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// A closed event, one that is not open yet, an archived one and one that does not exist answer a visitor and a
// signed-in stranger alike; the people of a closed event get in. CIB_TIMING=1 also compares how long they take.
func TestHiddenEventSitesAnswerAlike(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	gin.SetMode(gin.TestMode)
	var tag string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT tag FROM events WHERE id = $1`, f.eventID).Scan(&tag))
	stranger := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(stranger, "stranger@hidden.test", time.Now()))
	require.NoError(t, err)

	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test",
		Exercises: "exercises.example.test", EventDomain: "example.test"}
	router := gin.New()
	router.Use(middleware.ResolveEventTenant(middleware.NewEventTenantResolver(f.uc), hosts))
	router.GET("/site", func(c *gin.Context) { c.Status(http.StatusOK) })
	ask := func(tag string, person uuid.UUID) (string, time.Duration) {
		req := httptest.NewRequest(http.MethodGet, "/site", nil)
		req.Header.Set("Origin", "https://"+tag+".example.test")
		if person != uuid.Nil {
			req = req.WithContext(rbac.ContextWithCurrentUserSession(asPerson(f.standFixture, req.Context()), rbac.Claims{UserID: person}))
		}
		w := httptest.NewRecorder()
		started := time.Now()
		router.ServeHTTP(w, req)
		took := time.Since(started)
		body, readErr := io.ReadAll(w.Result().Body)
		require.NoError(t, readErr)
		return http.StatusText(w.Code) + "|" + w.Header().Get("Content-Type") + "|" + w.Header().Get("Cache-Control") + "|" + string(body), took
	}

	f.run(t, `UPDATE event_configs SET registration = 2 WHERE event_id = $1`, f.eventID)
	open, _ := ask(tag, uuid.Nil)
	require.Contains(t, open, "OK|", "a public event lets a visitor in")

	states := map[string][]string{
		"closed":       {`UPDATE event_configs SET registration = 0 WHERE event_id = $1`},
		"not yet open": {`UPDATE events SET publish_at = now() + interval '1 hour', start_at = now() + interval '2 hours', finish_at = now() + interval '3 hours', withdraw_at = now() + interval '4 hours' WHERE id = $1`},
		"held":         {`UPDATE events SET publish_held_at = now() WHERE id = $1`},
		"archived":     {`UPDATE events SET archive_at = now() - interval '1 minute' WHERE id = $1`},
		"missing":      nil,
	}
	restore := func() {
		f.run(t, `UPDATE event_configs SET registration = 2 WHERE event_id = $1`, f.eventID)
		f.run(t, `UPDATE events SET publish_at = now() - interval '48 hours', start_at = now() - interval '10 minutes', finish_at = now() + interval '2 hours',
			withdraw_at = now() + interval '26 hours', publish_held_at = NULL, archive_at = NULL WHERE id = $1`, f.eventID)
	}
	at := func(name string) string {
		restore()
		for _, query := range states[name] {
			f.run(t, query, f.eventID)
		}
		if name == "missing" {
			return "nosuchevent"
		}
		return tag
	}
	for _, person := range []uuid.UUID{uuid.Nil, stranger} {
		want, _ := ask(at("missing"), person)
		require.Contains(t, want, "Not Found|")
		for name := range states {
			got, _ := ask(at(name), person)
			require.Equal(t, want, got, "%s, signed in: %v", name, person != uuid.Nil)
		}
	}
	// The person of a closed event gets in, not before its access opens.
	in, _ := ask(at("closed"), f.captainID)
	require.Contains(t, in, "OK|")
	// A rejected one is an outsider to a closed event.
	f.run(t, `UPDATE event_participants SET status = $3 WHERE event_id = $1 AND user_id = $2`, f.eventID, f.captainID, participantModel.StatusRejected)
	rejected, _ := ask(at("closed"), f.captainID)
	outsider, _ := ask(at("missing"), stranger)
	require.Equal(t, outsider, rejected)
	f.run(t, `UPDATE event_participants SET status = $3 WHERE event_id = $1 AND user_id = $2`, f.eventID, f.captainID, participantModel.StatusPending)
	applicant, _ := ask(at("closed"), f.captainID)
	require.Contains(t, applicant, "OK|")
	early, _ := ask(at("not yet open"), f.captainID)
	require.Contains(t, early, "Not Found|")

	if os.Getenv("CIB_TIMING") == "" {
		return
	}
	for _, person := range []uuid.UUID{uuid.Nil, stranger} {
		// The classes take turns, so that whatever else the machine does is shared between them.
		took := map[string][]time.Duration{}
		for range 20 {
			for name := range states {
				tag := at(name)
				ask(tag, person) // the state has just changed: the first read is not counted
				for range 100 {
					_, d := ask(tag, person)
					took[name] = append(took[name], d)
				}
			}
		}
		for name, times := range took {
			slices.Sort(times)
			t.Logf("signed in %v, %-13s median %v p95 %v", person != uuid.Nil, name, times[len(times)/2], times[len(times)*95/100])
		}
	}
}
