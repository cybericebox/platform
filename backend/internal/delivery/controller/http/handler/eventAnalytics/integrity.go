package eventAnalytics

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// IntegrityUseCase is the Integrity part of IUseCase.
type IntegrityUseCase interface {
	GetEventAnalyticsIntegrity(ctx context.Context, eventID uuid.UUID, from, to *time.Time, filter eventAnalyticsUseCase.IntegrityFilter) (eventAnalyticsUseCase.IntegrityView, error)
	GetEventAnalyticsIntegrityFlags(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsUseCase.IntegrityFlag, error)
}

// initIntegrity registers the Integrity routes. Every one is sensitive
// (other teams' names): owner, write moderators and platform admins only (§7).
func (h *Handler) initIntegrity(router *gin.RouterGroup) {
	analytics := router.Group("events/:id/manage/analytics", h.prot.RequirePermission(rbac.PermSelf))
	analytics.GET("integrity", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsSensitiveRead), nil), h.integrity)
	analytics.GET("integrity/flags", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsSensitiveRead), nil), h.integrityFlags)
}

type (
	integrityResponse struct {
		Items []integrityItemResponse `json:"Items"`
		// Total counts the items matching the filter, before the response cap.
		Total int `json:"Total"`
		// Counts: flagged solves per signal kind (the filter apart from the
		// signal applies).
		Counts map[string]int `json:"Counts"`
		Period periodResponse `json:"Period"`
	}

	// integrityItemResponse is a flagged solve. ChallengeID and TeamID give
	// the filters of the attempts journal; SolvedAt bounds its span.
	integrityItemResponse struct {
		TeamChallengeID uuid.UUID `json:"TeamChallengeID"`
		TeamID          uuid.UUID `json:"TeamID"`
		TeamName        string    `json:"TeamName"`
		ChallengeID     uuid.UUID `json:"ChallengeID"`
		ChallengeName   string    `json:"ChallengeName"`
		Level           string    `json:"Level"`
		// Solved is false for a task flagged before any solve (cross_flag); At
		// is then the last suspicious submission, otherwise the solve.
		Solved  bool                      `json:"Solved"`
		At      time.Time                 `json:"At"`
		Signals []integritySignalResponse `json:"Signals"`
	}

	// integritySignalResponse: Kind is cross_flag or no_work.
	integritySignalResponse struct {
		Kind  string `json:"Kind"`
		Count int    `json:"Count"`
		// NoAccess and NoLab (no_work): the task was never opened (no file, no
		// hint), or the stand task had no contact with the stand.
		NoAccess bool `json:"NoAccess"`
		NoLab    bool `json:"NoLab"`
		// Owner (cross_flag): whose flag and which task. At: the last
		// cross_flag submission.
		Owner *integrityOwnerResponse `json:"Owner"`
		At    *time.Time              `json:"At"`
	}

	integrityOwnerResponse struct {
		TeamID        uuid.UUID `json:"TeamID"`
		TeamName      string    `json:"TeamName"`
		ChallengeID   uuid.UUID `json:"ChallengeID"`
		ChallengeName string    `json:"ChallengeName"`
		SameTask      bool      `json:"SameTask"`
	}

	integrityFlagResponse struct {
		TeamChallengeID uuid.UUID `json:"TeamChallengeID"`
		TeamID          uuid.UUID `json:"TeamID"`
		ChallengeID     uuid.UUID `json:"ChallengeID"`
		Count           int       `json:"Count"`
		Signals         []string  `json:"Signals"`
		// CrossFlagTimes: the submissions of another team's flag, to mark
		// those attempts in the journal.
		CrossFlagTimes []time.Time `json:"CrossFlagTimes"`
	}
)

// integrity godoc
// @Summary Flagged solves to review (no IP, no automatic action)
// @Description §6.6 Integrity. A solve (or a task, for cross_flag) is flagged by signals computed on read: cross_flag (the team submitted another team's flag) and no_work (never opened, no file and no hint, or a stand task without contact with the stand). Heaviest first. Hidden teams are excluded. Sensitive.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Param from query string false "period start (RFC 3339)"
// @Param to query string false "period end, exclusive (RFC 3339)"
// @Param signal query []string false "only solves with this signal (repeat: any of them)"  collectionFormat(multi)
// @Param teamId query []string false "only this team (repeat: any of them)"  collectionFormat(multi)
// @Param challengeId query []string false "only this task (repeat: any of them)"  collectionFormat(multi)
// @Success 200 {object} response.Response{data=integrityResponse}
// @Router /events/{id}/manage/analytics/integrity [get]
func (h *Handler) integrity(ctx *gin.Context) {
	v, ok := h.loadIntegrity(ctx)
	if !ok {
		return
	}
	out := integrityResponse{
		Items: make([]integrityItemResponse, 0, len(v.Items)), Total: v.Total, Counts: make(map[string]int, len(v.Counts)),
		Period: periodResponse{From: v.Period.From, To: v.Period.To},
	}
	for _, kind := range eventAnalyticsModel.IntegrityKinds {
		out.Counts[string(kind)] = v.Counts[kind]
	}
	for _, item := range v.Items {
		signals := make([]integritySignalResponse, 0, len(item.Signals))
		for _, s := range item.Signals {
			resp := integritySignalResponse{Kind: string(s.Kind), Count: s.Count, NoAccess: s.NoAccess, NoLab: s.NoLab}
			if s.Owner != nil {
				resp.Owner = &integrityOwnerResponse{TeamID: s.Owner.Team.ID, TeamName: s.Owner.Team.Name,
					ChallengeID: s.Owner.ChallengeID, ChallengeName: s.Owner.ChallengeName, SameTask: s.Owner.SameTask}
			}
			if !s.At.IsZero() {
				at := s.At
				resp.At = &at
			}
			signals = append(signals, resp)
		}
		resp := integrityItemResponse{
			TeamChallengeID: item.TeamChallengeID, TeamID: item.Team.ID, TeamName: item.Team.Name,
			ChallengeID: item.ChallengeID, ChallengeName: item.ChallengeName, Level: item.Level, Solved: item.Solved, At: item.At,
			Signals: signals,
		}
		out.Items = append(out.Items, resp)
	}
	response.AbortWithData(ctx, out)
}

func (h *Handler) loadIntegrity(ctx *gin.Context) (eventAnalyticsUseCase.IntegrityView, bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return eventAnalyticsUseCase.IntegrityView{}, false
	}
	from, to, ok := parsePeriod(ctx)
	if !ok {
		return eventAnalyticsUseCase.IntegrityView{}, false
	}
	filter, ok := parseIntegrityFilter(ctx)
	if !ok {
		return eventAnalyticsUseCase.IntegrityView{}, false
	}
	v, err := h.useCase.GetEventAnalyticsIntegrity(ctx, eventID, from, to, filter)
	if err != nil {
		response.AbortWithError(ctx, err)
		return eventAnalyticsUseCase.IntegrityView{}, false
	}
	return v, true
}

func parseIntegrityFilter(ctx *gin.Context) (eventAnalyticsUseCase.IntegrityFilter, bool) {
	var filter eventAnalyticsUseCase.IntegrityFilter
	for _, raw := range utils.QueryValues(ctx, "signal") {
		if !eventAnalyticsModel.ValidIntegrityKind(raw) {
			response.AbortWithBadRequest(ctx)
			return filter, false
		}
		filter.Signals = append(filter.Signals, eventAnalyticsModel.IntegrityKind(raw))
	}
	for name, target := range map[string]*[]uuid.UUID{"teamId": &filter.TeamIDs, "challengeId": &filter.ChallengeIDs} {
		ids, err := utils.ParseIDs(ctx.QueryArray(name))
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return filter, false
		}
		*target = ids
	}
	return filter, true
}

// integrityFlags godoc
// @Summary Flagged solves for the attempts journal
// @Description A marker per flagged solve: which team and task, and the kinds of its signals. No evidence and no other team's data. Whole event. Sensitive.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]integrityFlagResponse}
// @Router /events/{id}/manage/analytics/integrity/flags [get]
func (h *Handler) integrityFlags(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	flags, err := h.useCase.GetEventAnalyticsIntegrityFlags(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]integrityFlagResponse, 0, len(flags))
	for _, f := range flags {
		kinds := make([]string, 0, len(f.Signals))
		for _, k := range f.Signals {
			kinds = append(kinds, string(k))
		}
		out = append(out, integrityFlagResponse{TeamChallengeID: f.TeamChallengeID, TeamID: f.TeamID, ChallengeID: f.ChallengeID, Count: len(kinds), Signals: kinds, CrossFlagTimes: append([]time.Time{}, f.CrossFlagTimes...)})
	}
	response.AbortWithData(ctx, out)
}
