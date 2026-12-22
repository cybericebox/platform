package eventAnalytics

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/backend/internal/delivery/repository/eventAnalyticsRepo"
	eventAnalyticsModel "github.com/cybericebox/backend/internal/model/eventAnalytics"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
	"github.com/cybericebox/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/backend/internal/useCase/eventAnalytics"
)

// trafficUseCase answers with the access of one real viewer and one row of every traffic figure.
type trafficUseCase struct {
	IUseCase
	access eventAnalyticsModel.Access
}

func (f *trafficUseCase) RequireEventAnalytics(context.Context, uuid.UUID, rbac.Claims, eventAnalyticsUseCase.Level) error {
	return nil
}

func (f *trafficUseCase) EventAnalyticsAccess(context.Context, uuid.UUID, rbac.Claims) (eventAnalyticsModel.Access, error) {
	return f.access, nil
}

func (f *trafficUseCase) GetEventAnalyticsUsage(context.Context, uuid.UUID, *uuid.UUID, *time.Time, *time.Time) (eventAnalyticsUseCase.UsageView, error) {
	var user eventAnalyticsUseCase.UsageUserView
	user.VPN.Recent = append(user.VPN.Recent, eventAnalyticsUseCase.UsageSessionView{})
	user.Labs = []eventAnalyticsUseCase.UsageLabView{{Surface: "vpn", Attempts: 2}, {Surface: "proxy", Attempts: 3}}
	return eventAnalyticsUseCase.UsageView{Available: true, Users: []eventAnalyticsUseCase.UsageUserView{user}}, nil
}

func (f *trafficUseCase) GetEventAnalyticsStands(context.Context, uuid.UUID, *time.Time, *time.Time) (eventAnalyticsUseCase.StandsView, error) {
	return eventAnalyticsUseCase.StandsView{Available: true, Teams: []eventAnalyticsUseCase.StandTeamView{{}}}, nil
}

func (f *trafficUseCase) GetEventLabTelemetry(context.Context, uuid.UUID, uuid.UUID, *time.Time, *time.Time) (eventAnalyticsUseCase.LabTelemetryView, error) {
	return eventAnalyticsUseCase.LabTelemetryView{Available: true, Clients: []eventAnalyticsRepo.ClientMinute{{}}}, nil
}

func (f *trafficUseCase) GetEventAnalyticsReport(context.Context, uuid.UUID) (eventAnalyticsUseCase.ReportView, error) {
	return eventAnalyticsUseCase.ReportView{Available: true, Stands: &eventAnalyticsUseCase.StandsSummaryView{}}, nil
}

func serveTraffic(t *testing.T, access eventAnalyticsModel.Access, path string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}))
	}, response.WithErrorHandler)
	NewEventAnalyticsAPIHandler(&trafficUseCase{access: access}, allowAll{}).Init(router.Group("api"))
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/events/"+uuid.Must(uuid.NewV7()).String()+"/manage/analytics/"+path, nil))
	if w.Code != http.StatusOK {
		t.Fatalf("%s: status %d: %s", path, w.Code, w.Body.String())
	}
	return w
}

func TestTrafficFiguresAreForThePlatformOnly(t *testing.T) {
	role := func(r eventManagerModel.Role) *eventManagerModel.EventManager {
		return &eventManagerModel.EventManager{Role: r}
	}
	for _, tc := range []struct {
		name    string
		access  eventAnalyticsModel.Access
		traffic bool
	}{
		{"event owner", eventAnalyticsModel.ResolveAccess(role(eventManagerModel.RoleOwner), rbac.RoleUser), false},
		{"event moderator", eventAnalyticsModel.ResolveAccess(role(eventManagerModel.RoleManager), rbac.RoleUser), false},
		{"platform admin", eventAnalyticsModel.ResolveAccess(nil, rbac.RoleAdmin), true},
		// Every platform reader keeps the figures, as before.
		{"admin viewer", eventAnalyticsModel.ResolveAccess(nil, rbac.RoleAdminViewer), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			// JSON: every traffic key is there for the platform (zero included) and absent for the event's staff.
			for path, keys := range map[string][]string{
				"usage":  {"RxBytes", "TxBytes", "ProxyRequests", "ProxyBytes", "Requests", "BytesIn", "BytesOut"},
				"stands": {"VPNRxBytes", "VPNTxBytes", "RxBytes", "TxBytes"},
				"report": {"VPNRxBytes", "VPNTxBytes"},
				"lab-telemetry?team_id=" + uuid.Must(uuid.NewV7()).String(): {"RxBytes", "TxBytes"},
			} {
				body := serveTraffic(t, tc.access, path).Body.String()
				for _, key := range keys {
					if got := strings.Contains(body, `"`+key+`":`); got != tc.traffic {
						t.Errorf("%s %s: present %v, want %v", path, key, got, tc.traffic)
					}
				}
			}
			// The proxy row's Attempts are requests; the VPN row's stay.
			var usage struct {
				Data struct {
					Users []struct{ Labs []map[string]any }
				}
			}
			if err := json.Unmarshal(serveTraffic(t, tc.access, "usage").Body.Bytes(), &usage); err != nil {
				t.Fatal(err)
			}
			labs := usage.Data.Users[0].Labs
			if _, ok := labs[0]["Attempts"]; !ok {
				t.Error("the VPN row lost its attempts")
			}
			if _, ok := labs[1]["Attempts"]; ok != tc.traffic {
				t.Errorf("proxy requests present %v, want %v", ok, tc.traffic)
			}
			for path, column := range map[string]string{"usage/export.csv": usertext.ColVPNReceivedBytes, "stands/export.csv": usertext.ColVPNSentBytes} {
				text := strings.TrimPrefix(serveTraffic(t, tc.access, path).Body.String(), "\ufeff")
				records, err := csv.NewReader(strings.NewReader(text)).ReadAll()
				if err != nil {
					t.Fatalf("%s: %v", path, err)
				}
				if got := slices.Contains(records[0], column); got != tc.traffic {
					t.Errorf("%s: column %q present %v, want %v", path, column, got, tc.traffic)
				}
				if len(records[1]) != len(records[0]) {
					t.Errorf("%s: row of %d cells under %d columns", path, len(records[1]), len(records[0]))
				}
			}
		})
	}
}
