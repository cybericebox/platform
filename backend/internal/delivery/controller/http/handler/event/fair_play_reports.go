package event

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// fairPlayReportUseCase is what the organisers and the jury do with the reports of participants.
type fairPlayReportUseCase interface {
	ListFairPlayReports(ctx context.Context, eventID uuid.UUID, f eventUseCase.FairPlayReportFilter, limit int) ([]eventUseCase.FairPlayReportView, error)
	ListFairPlayReportsPage(ctx context.Context, eventID uuid.UUID, q eventUseCase.FairPlayTableQuery) ([]eventUseCase.FairPlayReportView, int64, error)
	GetFairPlayReport(ctx context.Context, eventID, reportID uuid.UUID) (eventUseCase.FairPlayReportView, error)
	AnswerFairPlayReport(ctx context.Context, eventID, reportID uuid.UUID, answer string, by uuid.UUID, mayAnswerProblem, mayDecide bool) (eventUseCase.FairPlayReportView, error)
	OpenFairPlayCaseFromReport(ctx context.Context, eventID, reportID, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
}

type (
	fairPlayReportResponse struct {
		ID          uuid.UUID  `json:"ID"`
		TeamID      uuid.UUID  `json:"TeamID"`
		TeamName    string     `json:"TeamName"`
		Kind        string     `json:"Kind"`
		ChallengeID *uuid.UUID `json:"ChallengeID"`
		// CaseID is the case an appeal is against.
		CaseID *uuid.UUID `json:"CaseID"`
		Body   string     `json:"Body"`
		// Context is what the platform attached when the report was sent: the team, the task, the state of the machines. No address.
		Context      map[string]any `json:"Context"`
		Status       string         `json:"Status"`
		Answer       string         `json:"Answer"`
		AnsweredBy   *uuid.UUID     `json:"AnsweredBy"`
		AnsweredAt   *time.Time     `json:"AnsweredAt"`
		OpenedCaseID *uuid.UUID     `json:"OpenedCaseID"`
		CreatedAt    time.Time      `json:"CreatedAt"`
	}

	answerFairPlayReportRequest struct {
		// Answer is the one answer, 1 to 2000 characters; the team gets it as a message.
		Answer string `json:"Answer" binding:"required,max=4000"`
	}
)

func toFairPlayReportResponse(v eventUseCase.FairPlayReportView) fairPlayReportResponse {
	ctxMap := map[string]any{}
	if len(v.Context) > 0 {
		_ = json.Unmarshal(v.Context, &ctxMap)
	}
	return fairPlayReportResponse{ID: v.ID, TeamID: v.TeamID, TeamName: v.TeamName, Kind: v.Kind, ChallengeID: v.ChallengeID, CaseID: v.CaseID, Body: v.Body, Context: ctxMap,
		Status: v.Status, Answer: v.Answer, AnsweredBy: v.AnsweredBy, AnsweredAt: v.AnsweredAt, OpenedCaseID: v.OpenedCaseID, CreatedAt: v.CreatedAt}
}

// listFairPlayReports godoc
// @Summary The reports of the participants of an event
// @Description Problems (for the organisers) and appeals (for the jury); the open and the newest first.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param kind query string false "problem or appeal"
// @Param status query string false "open or answered"
// @Param teamId query string false "reports of this team"
// @Param pageSize query int false "1-200, default 200; in the offset mode the size of a page"
// @Param openedCaseId query string false "the reports this case was opened from"
// @Param page query int false "offset mode: page number; the answer is then an offset page {Items, Total, Page, PageSize}, status and kind may repeat"
// @Param search query string false "offset mode: team name or text"
// @Param sortBy query string false "offset mode: team | created; without it the waiting and the newest first"
// @Param sortDir query string false "offset mode: asc | desc"
// @Success 200 {object} response.Response{data=[]fairPlayReportResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/fairplay/reports [get]
func (h *Handler) listFairPlayReports(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	if ctx.Query("page") != "" {
		h.listFairPlayReportsPage(ctx, eventID)
		return
	}
	f := eventUseCase.FairPlayReportFilter{Kind: ctx.Query("kind"), Status: ctx.Query("status")}
	if (f.Kind != "" && f.Kind != fairPlayCaseModel.ReportProblem && f.Kind != fairPlayCaseModel.ReportAppeal) || (f.Status != "" && f.Status != "open" && f.Status != "answered") {
		response.AbortWithBadRequest(ctx)
		return
	}
	var err error
	if raw := ctx.Query("teamId"); raw != "" {
		if f.TeamID, err = uuid.FromString(raw); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	if raw := ctx.Query("openedCaseId"); raw != "" {
		if f.OpenedCaseID, err = uuid.FromString(raw); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	limit := 0
	if raw := ctx.Query("pageSize"); raw != "" {
		if limit, err = strconv.Atoi(raw); err != nil || limit < 1 || limit > eventUseCase.MaxFairPlayCasePage {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	f.JuryView = h.juryView(ctx, eventID)
	items, err := h.useCase.ListFairPlayReports(ctx, eventID, f, limit)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]fairPlayReportResponse, 0, len(items))
	for _, v := range items {
		out = append(out, toFairPlayReportResponse(v))
	}
	response.AbortWithData(ctx, out)
}

func (h *Handler) listFairPlayReportsPage(ctx *gin.Context, eventID uuid.UUID) {
	q, ok := fairPlayTableQuery(ctx, map[string][]string{
		"status": {"open", "answered"},
		"kind":   {fairPlayCaseModel.ReportProblem, fairPlayCaseModel.ReportAppeal},
	})
	if !ok {
		return
	}
	q.JuryView = h.juryView(ctx, eventID)
	items, total, err := h.useCase.ListFairPlayReportsPage(ctx, eventID, q)
	if err != nil {
		tableQueryError(ctx, err)
		return
	}
	out := make([]fairPlayReportResponse, 0, len(items))
	for _, v := range items {
		out = append(out, toFairPlayReportResponse(v))
	}
	response.AbortWithData(ctx, pagination.NewOffsetPage(out, total, q.Page, q.PageSize))
}

// getFairPlayReport godoc
// @Summary One report of a participant
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param reportId path string true "report ID"
// @Success 200 {object} response.Response{data=fairPlayReportResponse}
// @Failure 404 {object} response.Response
// @Router /events/{id}/manage/fairplay/reports/{reportId} [get]
func (h *Handler) getFairPlayReport(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	reportID, err := uuid.FromString(ctx.Param("reportId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.GetFairPlayReport(ctx, eventID, reportID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	// A problem that no case is tied to is the organisers': to a juror it is a report that is not there.
	if reportHiddenFromJury(v) && h.juryView(ctx, eventID) {
		response.AbortWithError(ctx, fairPlayCaseModel.ErrFairPlayReportNotFound.Err())
		return
	}
	response.AbortWithData(ctx, toFairPlayReportResponse(v))
}

func reportHiddenFromJury(v eventUseCase.FairPlayReportView) bool {
	return v.Kind == fairPlayCaseModel.ReportProblem && v.CaseID == nil && v.OpenedCaseID == nil
}

// abortIfHiddenFromJury answers "not found" to a juror who is no organiser on a report hidden from them, as for an id that is not there:
// the answer does not tell that the report exists. It reports whether it answered.
func (h *Handler) abortIfHiddenFromJury(ctx *gin.Context, eventID, reportID uuid.UUID) bool {
	if !h.juryView(ctx, eventID) {
		return false
	}
	v, err := h.useCase.GetFairPlayReport(ctx, eventID, reportID)
	if err != nil || !reportHiddenFromJury(v) {
		return false
	}
	response.AbortWithError(ctx, fairPlayCaseModel.ErrFairPlayReportNotFound.Err())
	return true
}

// answerFairPlayReport godoc
// @Summary Answer a report
// @Description The one answer. A problem is answered by an organiser (event.attempts.update), an appeal by the jury (event.verdicts.decide) and by another person than the one who decided the case when there is another. The team gets the answer as a message, once.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param reportId path string true "report ID"
// @Param body body answerFairPlayReportRequest true "the answer"
// @Success 200 {object} response.Response{data=fairPlayReportResponse}
// @Failure 409 {object} response.Response
// @Router /events/{id}/manage/fairplay/reports/{reportId}/answer [post]
func (h *Handler) answerFairPlayReport(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	reportID, err := uuid.FromString(ctx.Param("reportId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if h.abortIfHiddenFromJury(ctx, eventID, reportID) {
		return
	}
	var req answerFairPlayReportRequest
	if err = ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	mayProblem, err := h.holds(ctx.Request.Context(), eventID, rights.EventAttemptsDecide)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	mayDecide, err := h.holds(ctx.Request.Context(), eventID, rights.EventVerdictsDecide)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	v, err := h.useCase.AnswerFairPlayReport(ctx, eventID, reportID, req.Answer, claims.UserID, mayProblem, mayDecide)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toFairPlayReportResponse(v))
}

// openFairPlayCaseFromReport godoc
// @Summary Open a case from a report
// @Description A report never opens a case by itself: a person presses the button. The case has the team of the report as its subject and the report as its fact; nobody is told. Opening it twice gives the same case.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param reportId path string true "report ID"
// @Success 200 {object} response.Response{data=fairPlayCaseDetailResponse}
// @Failure 404 {object} response.Response
// @Router /events/{id}/manage/fairplay/reports/{reportId}/case [post]
func (h *Handler) openFairPlayCaseFromReport(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	reportID, err := uuid.FromString(ctx.Param("reportId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if h.abortIfHiddenFromJury(ctx, eventID, reportID) {
		return
	}
	v, err := h.useCase.OpenFairPlayCaseFromReport(ctx, eventID, reportID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answers, keyErr := h.readsCaseAnswers(ctx, eventID)
	if keyErr != nil {
		response.AbortWithError(ctx, keyErr)
		return
	}
	out, err := toFairPlayDetailResponse(v, answers)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, out)
}
