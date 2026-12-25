package eventAnalytics

import (
	"context"
	"slices"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	labTrafficModel "github.com/cybericebox/platform/backend/internal/model/labTraffic"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// UsageUseCase is the Usage part of IUseCase.
type UsageUseCase interface {
	GetEventAnalyticsUsage(ctx context.Context, eventID uuid.UUID, teamID *uuid.UUID, from, to *time.Time) (eventAnalyticsUseCase.UsageView, error)
}

// initUsage registers the Usage routes on the analytics group.
func (h *Handler) initUsage(router *gin.RouterGroup) {
	analytics := router.Group("events/:id/manage/analytics", h.prot.RequirePermission(rbac.PermSelf))
	analytics.GET("usage", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead).WithData(authz.EventStatsPeopleRead), nil), h.usage)
	analytics.GET("usage/export.csv", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventExport).WithData(authz.EventStatsPeopleRead), nil), h.exportUsage)
}

type (
	// usageResponse: per participant, VPN connection state and lab access.
	// Available is false for an event without infrastructure.
	usageResponse struct {
		Available bool                 `json:"Available"`
		At        time.Time            `json:"At"`
		Summary   usageSummaryResponse `json:"Summary"`
		Users     []usageUserResponse  `json:"Users"`
		Period    periodResponse       `json:"Period"`
		// PeopleHidden: the caller sees the aggregates only (a read-only
		// moderator); Users is empty then.
		PeopleHidden bool `json:"PeopleHidden"`
	}

	usageSummaryResponse struct {
		Users         int64 `json:"Users"`
		OnlineNow     int64 `json:"OnlineNow"`
		VPNUsers      int64 `json:"VPNUsers"`
		ProxyUsers    int64 `json:"ProxyUsers"`
		Sessions      int64 `json:"Sessions"`
		OnlineSeconds int64 `json:"OnlineSeconds"`
		// The traffic figures here and below are absent without Access.Traffic.
		RxBytes       *int64 `json:"RxBytes,omitempty"`
		TxBytes       *int64 `json:"TxBytes,omitempty"`
		ProxyRequests *int64 `json:"ProxyRequests,omitempty"`
		ProxyBytes    *int64 `json:"ProxyBytes,omitempty"`
	}

	usageUserResponse struct {
		UserID   uuid.UUID `json:"UserID"`
		UserName string    `json:"UserName"`
		TeamID   uuid.UUID `json:"TeamID"`
		TeamName string    `json:"TeamName"`
		// LastSeenAt is the last request on the event, LastLabAt the last lab
		// access over the VPN or the proxy; null when never.
		LastSeenAt *time.Time         `json:"LastSeenAt"`
		LastLabAt  *time.Time         `json:"LastLabAt"`
		VPN        usageVPNResponse   `json:"VPN"`
		Proxy      usageProxyResponse `json:"Proxy"`
		Labs       []usageLabResponse `json:"Labs"`
	}

	// usageVPNResponse: Online means the last handshake is recent, never that
	// traffic flowed. Seconds is the online time of the period.
	usageVPNResponse struct {
		Online          bool                   `json:"Online"`
		LastHandshakeAt *time.Time             `json:"LastHandshakeAt"`
		FirstAt         *time.Time             `json:"FirstAt"`
		Sessions        int64                  `json:"Sessions"`
		Seconds         int64                  `json:"Seconds"`
		RxBytes         *int64                 `json:"RxBytes,omitempty"`
		TxBytes         *int64                 `json:"TxBytes,omitempty"`
		Recent          []usageSessionResponse `json:"Recent"`
	}

	usageSessionResponse struct {
		StartedAt time.Time `json:"StartedAt"`
		EndedAt   time.Time `json:"EndedAt"`
		Seconds   int64     `json:"Seconds"`
		RxBytes   *int64    `json:"RxBytes,omitempty"`
		TxBytes   *int64    `json:"TxBytes,omitempty"`
	}

	// usageProxyResponse sums the web proxy use over the whole event.
	usageProxyResponse struct {
		Requests *int64     `json:"Requests,omitempty"`
		BytesIn  *int64     `json:"BytesIn,omitempty"`
		BytesOut *int64     `json:"BytesOut,omitempty"`
		FirstAt  *time.Time `json:"FirstAt"`
		LastAt   *time.Time `json:"LastAt"`
	}

	// usageLabResponse: Surface is vpn or proxy; the counters cover the whole
	// event. VPN bytes count inner IP packets after decapsulation; proxy bytes
	// count HTTP bodies or relayed WebSocket data payloads (compressed if so
	// negotiated). They exclude the encrypted WireGuard demux traffic.
	usageLabResponse struct {
		ChallengeID uuid.UUID `json:"ChallengeID"`
		Task        string    `json:"Task"`
		Surface     string    `json:"Surface"`
		// Absent on a proxy row without Access.Traffic: there it counts requests.
		Attempts *int64 `json:"Attempts,omitempty"`
		// New permitted VPN flows started by the laboratory, separate from
		// participant Attempts. Zero for a proxy-only row or an older sender.
		LabInitiatedAttempts int64      `json:"LabInitiatedAttempts"`
		BytesIn              *int64     `json:"BytesIn,omitempty"`
		BytesOut             *int64     `json:"BytesOut,omitempty"`
		FirstAt              *time.Time `json:"FirstAt" extensions:"x-nullable"`
		LastAt               *time.Time `json:"LastAt" extensions:"x-nullable"`
	}
)

// usage godoc
// @Summary Per participant VPN connection state and lab access (VPN and web proxy)
// @Description Usage. Online is true when the last WireGuard handshake is at most 3 minutes old; it is never derived from traffic. VPN figures (sessions, online seconds, bytes) follow the period; the lab counters are cumulative over the whole event. Counts and times only, no addresses. Empty (Available=false) for an event without infrastructure. Not cached.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Param team query string false "only this team"
// @Param from query string false "period start (RFC 3339)"
// @Param to query string false "period end, exclusive (RFC 3339)"
// @Success 200 {object} response.Response{data=usageResponse}
// @Router /events/{id}/manage/analytics/usage [get]
func (h *Handler) usage(ctx *gin.Context) {
	access, ok := h.viewerAccess(ctx)
	if !ok {
		return
	}
	people := access.People
	v, ok := h.loadUsage(ctx, !people)
	if !ok {
		return
	}
	if !people {
		v.Users = nil
	}
	out := toUsageResponse(v)
	out.PeopleHidden = !people
	if !access.Traffic {
		out.withoutTraffic()
	}
	response.AbortWithData(ctx, out)
}

// seesPeople tells whether the caller may see the per-person rows (Access.People).
func (h *Handler) seesPeople(ctx *gin.Context) (bool, bool) {
	access, ok := h.viewerAccess(ctx)
	return access.People, ok
}

// viewerAccess is what the caller may see in this event: the handlers cut their answers by it.
func (h *Handler) viewerAccess(ctx *gin.Context) (eventAnalyticsModel.Access, bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return eventAnalyticsModel.Access{}, false
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return eventAnalyticsModel.Access{}, false
	}
	access, err := h.useCase.EventAnalyticsAccess(ctx, eventID, claims)
	if err != nil {
		response.AbortWithError(ctx, err)
		return eventAnalyticsModel.Access{}, false
	}
	return access, true
}

// withoutTraffic takes the byte and proxy request figures out of the answer: absent, not zero.
func (r *usageResponse) withoutTraffic() {
	s := &r.Summary
	s.RxBytes, s.TxBytes, s.ProxyRequests, s.ProxyBytes = nil, nil, nil, nil
	for i := range r.Users {
		u := &r.Users[i]
		u.VPN.RxBytes, u.VPN.TxBytes = nil, nil
		for j := range u.VPN.Recent {
			u.VPN.Recent[j].RxBytes, u.VPN.Recent[j].TxBytes = nil, nil
		}
		u.Proxy.Requests, u.Proxy.BytesIn, u.Proxy.BytesOut = nil, nil, nil
		for j := range u.Labs {
			l := &u.Labs[j]
			l.BytesIn, l.BytesOut = nil, nil
			if l.Surface == string(labTrafficModel.SurfaceProxy) {
				l.Attempts = nil
			}
		}
	}
}

// loadUsage reads the usage of the event. eventWide ignores the team and period filters: a viewer who sees the
// totals only gets them for the whole event, so a small team or a narrow window cannot single out one person.
func (h *Handler) loadUsage(ctx *gin.Context, eventWide bool) (eventAnalyticsUseCase.UsageView, bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return eventAnalyticsUseCase.UsageView{}, false
	}
	from, to, ok := parsePeriod(ctx)
	if !ok {
		return eventAnalyticsUseCase.UsageView{}, false
	}
	var teamID *uuid.UUID
	if raw := ctx.Query("team"); raw != "" {
		id, err := uuid.FromString(raw)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return eventAnalyticsUseCase.UsageView{}, false
		}
		teamID = &id
	}
	if eventWide {
		teamID, from, to = nil, nil, nil
	}
	v, err := h.useCase.GetEventAnalyticsUsage(ctx, eventID, teamID, from, to)
	if err != nil {
		response.AbortWithError(ctx, err)
		return eventAnalyticsUseCase.UsageView{}, false
	}
	return v, true
}

func toUsageResponse(v eventAnalyticsUseCase.UsageView) usageResponse {
	s := v.Summary
	out := usageResponse{
		Available: v.Available, At: v.At, Period: periodResponse{From: v.Period.From, To: v.Period.To},
		Summary: usageSummaryResponse{
			Users: s.Users, OnlineNow: s.OnlineNow, VPNUsers: s.VPNUsers, ProxyUsers: s.ProxyUsers, Sessions: s.Sessions,
			OnlineSeconds: s.OnlineSeconds, RxBytes: &s.RxBytes, TxBytes: &s.TxBytes, ProxyRequests: &s.ProxyRequests, ProxyBytes: &s.ProxyBytes,
		},
		Users: make([]usageUserResponse, 0, len(v.Users)),
	}
	for _, u := range v.Users {
		recent := make([]usageSessionResponse, 0, len(u.VPN.Recent))
		for _, r := range u.VPN.Recent {
			recent = append(recent, usageSessionResponse{StartedAt: r.StartedAt, EndedAt: r.EndedAt, Seconds: r.Seconds, RxBytes: &r.RxBytes, TxBytes: &r.TxBytes})
		}
		labs := make([]usageLabResponse, 0, len(u.Labs))
		for _, l := range u.Labs {
			labs = append(labs, usageLabResponse{
				ChallengeID: l.ChallengeID, Task: l.Task, Surface: l.Surface, Attempts: &l.Attempts, LabInitiatedAttempts: l.LabInitiatedAttempts,
				BytesIn: &l.BytesIn, BytesOut: &l.BytesOut, FirstAt: l.FirstAt, LastAt: l.LastAt,
			})
		}
		out.Users = append(out.Users, usageUserResponse{
			UserID: u.UserID, UserName: u.UserName, TeamID: u.TeamID, TeamName: u.TeamName,
			LastSeenAt: u.LastSeenAt, LastLabAt: u.LastLabAt,
			VPN: usageVPNResponse{
				Online: u.VPN.Online, LastHandshakeAt: u.VPN.LastHandshakeAt, FirstAt: u.VPN.FirstAt, Sessions: u.VPN.Sessions,
				Seconds: u.VPN.Seconds, RxBytes: &u.VPN.RxBytes, TxBytes: &u.VPN.TxBytes, Recent: recent,
			},
			Proxy: usageProxyResponse{
				Requests: &u.Proxy.Requests, BytesIn: &u.Proxy.BytesIn, BytesOut: &u.Proxy.BytesOut, FirstAt: u.Proxy.FirstAt, LastAt: u.Proxy.LastAt,
			},
			Labs: labs,
		})
	}
	return out
}

// exportUsage godoc
// @Summary Per participant usage as CSV (UTF-8 with BOM); owner, write moderators and platform staff only
// @Tags event-analytics
// @Produce text/csv
// @Param id path string true "event ID"
// @Param team query string false "only this team"
// @Param from query string false "period start (RFC 3339)"
// @Param to query string false "period end, exclusive (RFC 3339)"
// @Success 200 {string} string "CSV"
// @Router /events/{id}/manage/analytics/usage/export.csv [get]
func (h *Handler) exportUsage(ctx *gin.Context) {
	access, ok := h.viewerAccess(ctx)
	if !ok {
		return
	}
	if !access.People {
		response.AbortWithError(ctx, eventAnalyticsModel.ErrEventAnalyticsSensitiveForbidden.Err())
		return
	}
	v, ok := h.loadUsage(ctx, false)
	if !ok {
		return
	}
	w := startAnalyticsCSV(ctx, "usage")
	hidden := trafficColumns(access, usageCSVHeader, usageTrafficColumns)
	_ = w.Write(withoutColumns(usageCSVHeader, hidden))
	for _, u := range v.Users {
		_ = w.Write(withoutColumns(usageCSVRow(u), hidden))
	}
	w.Flush()
}

var usageCSVHeader = []string{usertext.ColParticipant, usertext.ColTeam, usertext.ColVPNOnlineNow, usertext.ColLastVPNConnectUTC, usertext.ColFirstVPNConnectUTC, usertext.ColVPNSessions, usertext.ColVPNOnlineSeconds,
	usertext.ColVPNReceivedBytes, usertext.ColVPNSentBytes, usertext.ColProxyRequests, usertext.ColProxyReceivedBytes, usertext.ColProxySentBytes, usertext.ColFirstProxyRequestUTC, usertext.ColLastProxyRequestUTC}

var usageTrafficColumns = []string{usertext.ColVPNReceivedBytes, usertext.ColVPNSentBytes, usertext.ColProxyRequests, usertext.ColProxyReceivedBytes, usertext.ColProxySentBytes}

// trafficColumns marks the CSV columns this viewer does not get.
func trafficColumns(access eventAnalyticsModel.Access, header, traffic []string) []bool {
	hidden := make([]bool, len(header))
	for i, name := range header {
		hidden[i] = !access.Traffic && slices.Contains(traffic, name)
	}
	return hidden
}

func withoutColumns(row []string, hidden []bool) []string {
	out := make([]string, 0, len(row))
	for i, cell := range row {
		if !hidden[i] {
			out = append(out, cell)
		}
	}
	return out
}

func usageCSVRow(u eventAnalyticsUseCase.UsageUserView) []string {
	n := func(v int64) string { return strconv.FormatInt(v, 10) }
	online := "0"
	if u.VPN.Online {
		online = "1"
	}
	return []string{csvCellText(u.UserName), csvCellText(u.TeamName), online, csvTimePtr(u.VPN.LastHandshakeAt), csvTimePtr(u.VPN.FirstAt),
		n(u.VPN.Sessions), n(u.VPN.Seconds), n(u.VPN.RxBytes), n(u.VPN.TxBytes),
		n(u.Proxy.Requests), n(u.Proxy.BytesIn), n(u.Proxy.BytesOut), csvTimePtr(u.Proxy.FirstAt), csvTimePtr(u.Proxy.LastAt)}
}
