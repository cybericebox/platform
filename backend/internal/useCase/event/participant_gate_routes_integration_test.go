package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/limits"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// wholeAPI is the whole HTTP surface over the real event use case; a port of another use case stays nil.
type otherPorts struct{ handler.IUseCase }

type wholeAPI struct {
	*event.EventUseCase
	otherPorts
}

// participantAsk says what a participant who has not confirmed gets from a route under /api/events.
type participantAsk int

const (
	// refusedTasks: the route carries task data and answers the refusal of closed tasks.
	refusedTasks participantAsk = iota + 1
	// openWithoutTasks: registration, the team, the pages to confirm, the event's own face. No name or text of a task.
	openWithoutTasks
)

// participantRoutes is the decision about every route a participant can ask. A new route has no decision and fails the
// test: put h.tasksOpen on it when it carries anything of the tasks, then list it.
var participantRoutes = map[string]participantAsk{
	"GET /api/events/:id/content-images/:fileID":                              openWithoutTasks,
	"GET /api/events/:id/content/pages/:slug/results/:blockID":                openWithoutTasks,
	"GET /api/events/:id/content/pages/:slug":                                 openWithoutTasks,
	"GET /api/events/:id/content/pages":                                       openWithoutTasks,
	"GET /api/events/:id/favicon/:fileID":                                     openWithoutTasks,
	"POST /api/events/:id/forms/:formID/response":                             openWithoutTasks,
	"GET /api/events/:id/forms/:formID":                                       openWithoutTasks,
	"GET /api/events/:id/forms/pending":                                       openWithoutTasks,
	"GET /api/events/:id/logo/:fileID":                                        openWithoutTasks,
	"GET /api/events/:id/preview-picture/:fileID":                             openWithoutTasks,
	"GET /api/events/:id/results/changes":                                     openWithoutTasks,
	"GET /api/events/:id/results/live":                                        openWithoutTasks,
	"GET /api/events/:id/results/participation":                               refusedTasks,
	"GET /api/events/:id/results/screen":                                      openWithoutTasks,
	"GET /api/events/:id/results/team":                                        openWithoutTasks,
	"GET /api/events/:id/results":                                             openWithoutTasks,
	"POST /api/events/:id/teams/:teamID/captain":                              openWithoutTasks,
	"PUT /api/events/:id/teams/:teamID/fields":                                openWithoutTasks,
	"POST /api/events/:id/teams/:teamID/join-code":                            openWithoutTasks,
	"POST /api/events/:id/teams/:teamID/members/:userID/kick":                 openWithoutTasks,
	"DELETE /api/events/:id/teams/:teamID":                                    openWithoutTasks,
	"PUT /api/events/:id/teams/:teamID":                                       openWithoutTasks,
	"GET /api/events/:id/teams/challenges/:challengeID/files/:fileID":         refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/hints/:hintID/unlock": refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/lab/link":             refusedTasks,
	"GET /api/events/:id/teams/challenges/:challengeID/lab":                   refusedTasks,
	"GET /api/events/:id/teams/challenges/:challengeID/media/:fileID":         refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/open":                 refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/read":                 refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/run-checks":           refusedTasks,
	"GET /api/events/:id/teams/challenges/:challengeID/solves":                refusedTasks,
	"POST /api/events/:id/teams/challenges/:challengeID/submit":               refusedTasks,
	"GET /api/events/:id/teams/challenges/mine":                               refusedTasks,
	"GET /api/events/:id/teams/exercises/:exerciseID/cover":                   refusedTasks,
	"GET /api/events/:id/teams/exercises/:exerciseID/files/:fileID":           refusedTasks,
	"GET /api/events/:id/teams/fairplay/reports":                              openWithoutTasks,
	"POST /api/events/:id/teams/fairplay/reports":                             openWithoutTasks,
	"POST /api/events/:id/teams/join":                                         openWithoutTasks,
	"POST /api/events/:id/teams/labs/:labID/restart":                          refusedTasks,
	"POST /api/events/:id/teams/labs/:labID/stop":                             refusedTasks,
	"GET /api/events/:id/teams/labs/:labID":                                   refusedTasks,
	"GET /api/events/:id/teams/labs/stand":                                    refusedTasks,
	"GET /api/events/:id/teams/labs/vpn/status":                               refusedTasks,
	"GET /api/events/:id/teams/labs/vpn":                                      refusedTasks,
	"POST /api/events/:id/teams/mine/form":                                    openWithoutTasks,
	"POST /api/events/:id/teams/mine/leave":                                   openWithoutTasks,
	"GET /api/events/:id/teams/mine/members":                                  openWithoutTasks,
	"GET /api/events/:id/teams/mine":                                          openWithoutTasks,
	"POST /api/events/:id/teams":                                              openWithoutTasks,
	"GET /api/events/self/answer-files/:fileID":                               openWithoutTasks,
	"POST /api/events/self/answer-files":                                      openWithoutTasks,
	"GET /api/events/self/info":                                               openWithoutTasks,
	"POST /api/events/self/invitation/accept":                                 openWithoutTasks,
	"POST /api/events/self/invitation/decline":                                openWithoutTasks,
	"GET /api/events/self/join/info":                                          openWithoutTasks,
	"POST /api/events/self/join/invitation/accept":                            openWithoutTasks,
	"POST /api/events/self/join":                                              openWithoutTasks,
	"GET /api/events/self/live-screen/results/live":                           openWithoutTasks,
	"GET /api/events/self/live-screen/results":                                openWithoutTasks,
	"GET /api/events/self/live-screen/version":                                openWithoutTasks,
	"GET /api/events/self/live-screen":                                        openWithoutTasks,
	"GET /api/events/self/opening":                                            openWithoutTasks,
	"GET /api/events/self/participant-answers":                                openWithoutTasks,
	"PUT /api/events/self/participant-answers":                                openWithoutTasks,
	"GET /api/events/self/participant-form":                                   openWithoutTasks,
	"POST /api/events/self/participant-form":                                  openWithoutTasks,
	"GET /api/events/self/participant-info":                                   openWithoutTasks,
	"POST /api/events/self/participation/withdraw":                            openWithoutTasks,
	"GET /api/events/self/profile-step":                                       openWithoutTasks,
	"POST /api/events/self/profile-step":                                      openWithoutTasks,
	"PUT /api/events/self/pseudonym":                                          openWithoutTasks,
	"GET /api/events/self/public-info":                                        openWithoutTasks,
	"GET /api/events/self/sign-in-code":                                       openWithoutTasks,
	"POST /api/events/self/sign-in-code":                                      openWithoutTasks,
	"GET /api/events/self/team-fields":                                        openWithoutTasks,
	"POST /api/events/:id/pages/:slug/confirm":                                openWithoutTasks,
}

func TestTasksStayClosedOnEveryParticipantRoute(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	gin.SetMode(gin.TestMode)
	limits.Set(config.LimitsConfig{StreamsPerUser: 64})
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	build := func(user uuid.UUID) *gin.Engine {
		prot := protection.New(protection.Dependencies{UseCase: participantSession{id: user}, Config: auth, Rights: rightsRepo.New(f.db.Queries), Factors: rights.FactorsOff})
		engine := gin.New()
		engine.Use(gin.RecoveryWithWriter(nil), response.WithErrorHandler)
		handler.NewAPIHandler(wholeAPI{EventUseCase: f.uc}, prot, auth).Init(engine)
		return engine
	}
	router := build(f.captainID)

	var tag, exercise, task, set string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT tag FROM events WHERE id = $1", f.eventID).Scan(&tag))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT s.exercise_id::text, t.snapshot->>'name', x.name FROM event_challenges c JOIN team_challenges t ON t.event_challenge_id = c.id
		JOIN event_exercises s ON s.id = c.event_exercise_id JOIN exercises x ON x.id = s.exercise_id WHERE c.id = $1 LIMIT 1`, f.staticChallenge).Scan(&exercise, &task, &set))
	require.NotEmpty(t, task)
	// A solve before the agreement is asked: the results have something that must not name the task.
	solved, err := f.submit("ICE{x}")
	require.NoError(t, err)
	require.True(t, solved.Correct)
	page := f.taskAccessPage(t, "rules")
	f.gate(t, page, false, "challenge.view")

	ask := func(method, path string) (int, int, string) {
		body := `{}`
		if strings.HasSuffix(path, "/submit") {
			body = `{"Answer":"ICE{x}"}`
		}
		reqCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		req := httptest.NewRequestWithContext(reqCtx, method, path, strings.NewReader(body))
		req.Host = hosts.API
		req.Header.Set("Origin", "https://"+tag+".example.test")
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		var answer struct{ Status struct{ Code int } }
		_ = json.Unmarshal(w.Body.Bytes(), &answer)
		return w.Code, answer.Status.Code, w.Body.String()
	}
	// The code of the refusal of closed tasks, the one the client tells apart from every other.
	const closedCode = 71340
	some := func() string { return uuid.Must(uuid.NewV7()).String() }
	params := strings.NewReplacer(":id", f.eventID.String(), ":challengeID", f.staticChallenge.String(), ":teamID", f.blueID.String(), ":userID", f.captainID.String(),
		":exerciseID", exercise, ":slug", "rules", ":fileID", some(), ":hintID", some(), ":labID", some(), ":blockID", "res", ":formID", some(), ":attemptID", some())
	silent := func(route, body string) {
		for _, secret := range []string{task, set, f.staticChallenge.String()} {
			require.NotContains(t, body, secret, "%s tells of a task", route)
		}
	}
	mounted := map[string]bool{}
	routes := router.Routes()
	sort.Slice(routes, func(i, j int) bool { return routes[i].Path+routes[i].Method < routes[j].Path+routes[j].Method })
	for _, route := range routes {
		if !strings.HasPrefix(route.Path, "/api/events/:id") && !strings.HasPrefix(route.Path, "/api/events/self/") {
			continue
		}
		name := route.Method + " " + route.Path
		// Confirming is what opens the tasks: asked at the end.
		if strings.HasSuffix(route.Path, "/pages/:slug/confirm") {
			mounted[name] = true
			continue
		}
		path := params.Replace(route.Path)
		if strings.HasSuffix(route.Path, "/results/changes") {
			path += "?since=0"
		}
		if strings.HasSuffix(route.Path, "/results/live") {
			path += "?lastEventId=0"
		}
		status, code, body := ask(route.Method, path)
		silent(name, body)
		decision, decided := participantRoutes[name]
		switch {
		case decided:
			mounted[name] = true
			if decision == refusedTasks {
				require.Equal(t, closedCode, code, "%s: %d %s", name, status, body)
			} else {
				require.NotEqual(t, closedCode, code, "%s", name)
			}
		case strings.Contains(route.Path, "/manage/"):
			// The organisers' routes, the demonstration among them: a participant is not let in at all.
			require.Contains(t, []int{http.StatusForbidden, http.StatusNotFound}, status, "%s: %s", name, body)
		default:
			// Routes of the platform's admin: the same.
			require.Equal(t, http.StatusForbidden, status, "%s is a route nobody decided about: %s", name, body)
		}
	}
	for name := range participantRoutes {
		require.True(t, mounted[name], "%s is listed but not mounted", name)
	}

	// The results are read as the settings say, the solve counted and its task not named; a person may write to the organisers.
	for _, path := range []string{"/results", "/results/team", "/results/changes?since=0"} {
		status, code, body := ask(http.MethodGet, "/api/events/"+f.eventID.String()+path)
		require.Equal(t, http.StatusOK, status, "%s: %d %s", path, code, body)
		silent(path, body)
	}
	status, _, report := ask(http.MethodGet, "/api/events/"+f.eventID.String()+"/teams/fairplay/reports")
	require.Equal(t, http.StatusOK, status, report)

	// The signal stream does not name the board; the own team and the results stay.
	_, _, stream := ask(http.MethodGet, "/api/signals/live?site=event&event="+f.eventID.String()+"&want=board,team,results")
	require.Contains(t, stream, `"team":`)
	require.NotContains(t, stream, `"board":`)
	require.Contains(t, stream, `"results":`)

	// Somebody who takes no part has nothing to confirm: the results open to them as before.
	participant := router
	router = build(f.ownerID)
	_, code, body := ask(http.MethodGet, "/api/events/"+f.eventID.String()+"/results")
	require.NotEqual(t, closedCode, code, body)
	router = participant

	_, code, info := ask(http.MethodGet, "/api/events/self/participant-info")
	require.NotEqual(t, closedCode, code)
	require.Contains(t, info, `"Slug":"rules"`, "the participant info says what waits")

	_, code, body = ask(http.MethodPost, "/api/events/"+f.eventID.String()+"/pages/rules/confirm")
	require.Equal(t, 10000, code, body)
	_, code, body = ask(http.MethodGet, "/api/events/"+f.eventID.String()+"/teams/challenges/mine")
	require.Equal(t, 10000, code, body)
	require.Contains(t, body, task, "the board opens once confirmed")
	_, _, info = ask(http.MethodGet, "/api/events/self/participant-info")
	require.Contains(t, info, `"Blocking":[]`)

	// New required fields close the tasks the same way, until the person fills them.
	yes := true
	_, err = f.uc.ConfigureParticipantForm(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Required: true, RequireExisting: &yes, BlockSubmissions: &yes,
		Document: eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "city", Type: eventContentModel.BlockField, Key: "city", Input: "text", Label: "City", Required: true}}}})
	require.NoError(t, err)
	_, code, body = ask(http.MethodGet, "/api/events/"+f.eventID.String()+"/teams/challenges/mine")
	require.Equal(t, closedCode, code, body)
	_, _, info = ask(http.MethodGet, "/api/events/self/participant-info")
	require.Contains(t, info, `"Kind":"fields"`)
	require.Contains(t, info, `"Slug":"profile"`)
}
