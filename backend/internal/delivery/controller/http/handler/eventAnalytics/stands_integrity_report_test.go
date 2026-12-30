package eventAnalytics

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// sectionsUseCase serves the stands, integrity and report routes; the other
// calls panic on the nil embedded interface.
type sectionsUseCase struct {
	IUseCase
	filter    eventAnalyticsUseCase.IntegrityFilter
	integrity eventAnalyticsUseCase.IntegrityView
	flags     []eventAnalyticsUseCase.IntegrityFlag
	report    eventAnalyticsUseCase.ReportView
	stands    eventAnalyticsUseCase.StandsView
}

func (f *sectionsUseCase) EventAnalyticsAccess(context.Context, uuid.UUID, rbac.Claims) (eventAnalyticsModel.Access, error) {
	return eventAnalyticsModel.Access{Sections: true, Sensitive: true, Export: true, People: true, Traffic: true}, nil
}

func (f *sectionsUseCase) GetEventAnalyticsIntegrity(_ context.Context, _ uuid.UUID, _, _ *time.Time, filter eventAnalyticsUseCase.IntegrityFilter) (eventAnalyticsUseCase.IntegrityView, error) {
	f.filter = filter
	return f.integrity, nil
}

func (f *sectionsUseCase) GetEventAnalyticsIntegrityFlags(context.Context, uuid.UUID) ([]eventAnalyticsUseCase.IntegrityFlag, error) {
	return f.flags, nil
}

func (f *sectionsUseCase) GetEventAnalyticsReport(context.Context, uuid.UUID) (eventAnalyticsUseCase.ReportView, error) {
	return f.report, nil
}

func (f *sectionsUseCase) GetEventAnalyticsStands(context.Context, uuid.UUID, *time.Time, *time.Time) (eventAnalyticsUseCase.StandsView, error) {
	return f.stands, nil
}

func serveSections(t *testing.T, uc IUseCase, target string) *httptest.ResponseRecorder {
	t.Helper()
	return serveSectionsWith(t, uc, http.MethodGet, target, "")
}

func serveSectionsWith(t *testing.T, uc IUseCase, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}))
	}, response.WithErrorHandler)
	NewEventAnalyticsAPIHandler(uc, allowAll{}).Init(router.Group("api"))
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w, req)
	return w
}

func sectionsURL(route string) string {
	return "/api/events/" + uuid.Must(uuid.NewV7()).String() + "/manage/analytics/" + route
}

func TestIntegrityIsSensitiveAndReadsFilter(t *testing.T) {
	uc := &sectionsUseCase{}
	team, task := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	w := serveSections(t, uc, sectionsURL("integrity?signal=no_work&teamId="+team.String()+"&challengeId="+task.String()))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventAnalyticsUseCase.IntegrityFilter{
		Signals: []eventAnalyticsModel.IntegrityKind{eventAnalyticsModel.IntegrityNoWork}, TeamIDs: []uuid.UUID{team}, ChallengeIDs: []uuid.UUID{task},
	}, uc.filter)

	uc = &sectionsUseCase{}
	require.Equal(t, http.StatusOK, serveSections(t, uc, sectionsURL("integrity?signal=cross_flag&signal=no_work")).Code)
	require.Equal(t, []eventAnalyticsModel.IntegrityKind{eventAnalyticsModel.IntegrityCrossFlag, eventAnalyticsModel.IntegrityNoWork}, uc.filter.Signals)

	// No parameters: no filter.
	uc = &sectionsUseCase{}
	require.Equal(t, http.StatusOK, serveSections(t, uc, sectionsURL("integrity")).Code)
	require.Equal(t, eventAnalyticsUseCase.IntegrityFilter{}, uc.filter)

	for _, bad := range []string{"signal=too_fast", "teamId=nope", "challengeId=1"} {
		require.Equal(t, http.StatusBadRequest, serveSections(t, &sectionsUseCase{}, sectionsURL("integrity?"+bad)).Code, bad)
	}
}

func TestIntegrityResponseCarriesEvidence(t *testing.T) {
	item := eventAnalyticsModel.FlaggedSolve{
		Team: eventAnalyticsModel.IntegrityTeam{Name: "A"}, ChallengeName: "Web", Level: "easy",
		Signals: []eventAnalyticsModel.IntegritySignal{{Kind: eventAnalyticsModel.IntegrityNoWork, NoLab: true}},
	}
	uc := &sectionsUseCase{integrity: eventAnalyticsUseCase.IntegrityView{Items: []eventAnalyticsModel.FlaggedSolve{item}, Total: 1,
		Counts: map[eventAnalyticsModel.IntegrityKind]int{eventAnalyticsModel.IntegrityNoWork: 1}}}
	w := serveSections(t, uc, sectionsURL("integrity"))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"Kind":"no_work"`)
	require.Contains(t, w.Body.String(), `"NoAccess":false,"NoLab":true`)
	require.Contains(t, w.Body.String(), `"cross_flag":0`, "every kind has a count")
}

func TestIntegrityFlagsAreSensitive(t *testing.T) {
	tc := uuid.Must(uuid.NewV7())
	uc := &sectionsUseCase{flags: []eventAnalyticsUseCase.IntegrityFlag{{TeamChallengeID: tc, Signals: []eventAnalyticsModel.IntegrityKind{eventAnalyticsModel.IntegrityCrossFlag, eventAnalyticsModel.IntegrityNoWork}}}}
	w := serveSections(t, uc, sectionsURL("integrity/flags"))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"Count":2`)
	require.NotContains(t, w.Body.String(), "Name", "the journal marker carries no names")

}

func TestStandsNeedSectionAccess(t *testing.T) {
	uc := &sectionsUseCase{stands: eventAnalyticsUseCase.StandsView{Available: true, Teams: []eventAnalyticsUseCase.StandTeamView{{TeamName: "A", Status: "ready"}}}}
	w := serveSections(t, uc, sectionsURL("stands"))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"TeamName":"A"`)

	w = serveSections(t, uc, sectionsURL("stands/export.csv"))
	require.Equal(t, http.StatusOK, w.Code)
	require.Contains(t, w.Body.String(), "ready")
}

func TestReportZipHoldsTheTablesAfterTheFinish(t *testing.T) {
	finish := time.Date(2026, 9, 29, 16, 0, 0, 0, time.UTC)
	uc := &sectionsUseCase{report: eventAnalyticsUseCase.ReportView{
		Available: true, EventName: "=Evil", FinishAt: &finish,
		Ranking:           []eventAnalyticsUseCase.ReportRankView{{Rank: 1, Name: "A", Points: 100}},
		TaskRows:          []eventAnalyticsUseCase.ReportTaskView{{Name: "Web", Solves: 1}},
		ParticipantFunnel: []eventAnalyticsUseCase.FunnelStepView{{Key: "registered", Count: 5}},
		Series:            []eventAnalyticsUseCase.SeriesPointView{{At: finish, Attempts: 2}, {At: finish.Add(5 * time.Minute)}},
	}}
	w := serveSections(t, uc, sectionsURL("report/export.zip"))
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "application/zip", w.Header().Get("Content-Type"))

	zr, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
	require.NoError(t, err)
	var names []string
	for _, f := range zr.File {
		names = append(names, f.Name)
	}
	sort.Strings(names)
	require.Equal(t, []string{"activity.csv", "funnel.csv", "ranking.csv", "summary.csv", "tasks.csv"}, names)
	summary, err := zr.Open("summary.csv")
	require.NoError(t, err)
	defer summary.Close()
	buf := new(bytes.Buffer)
	_, _ = buf.ReadFrom(summary)
	require.Contains(t, buf.String(), "'=Evil")
}

func TestReportZipBeforeTheFinishIsConflict(t *testing.T) {
	w := serveSections(t, &sectionsUseCase{}, sectionsURL("report/export.zip"))
	require.Equal(t, http.StatusConflict, w.Code, w.Body.String())
}

func TestIntegrityResponseCarriesCrossFlag(t *testing.T) {
	at := time.Date(2026, 9, 29, 12, 0, 0, 0, time.UTC)
	item := eventAnalyticsModel.FlaggedSolve{
		Team: eventAnalyticsModel.IntegrityTeam{Name: "Thief"}, ChallengeName: "Web", Level: "hard", At: at,
		Signals: []eventAnalyticsModel.IntegritySignal{
			{Kind: eventAnalyticsModel.IntegrityCrossFlag, Count: 2, At: at, Owner: &eventAnalyticsModel.IntegrityCrossOwner{
				Team: eventAnalyticsModel.IntegrityTeam{Name: "Victim"}, ChallengeName: "Crypto"}},
		},
	}
	uc := &sectionsUseCase{integrity: eventAnalyticsUseCase.IntegrityView{Items: []eventAnalyticsModel.FlaggedSolve{item}, Total: 1}}
	w := serveSections(t, uc, sectionsURL("integrity"))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"Solved":false`)
	require.Contains(t, w.Body.String(), `"Owner":{"TeamID":"00000000-0000-0000-0000-000000000000","TeamName":"Victim"`)
}
