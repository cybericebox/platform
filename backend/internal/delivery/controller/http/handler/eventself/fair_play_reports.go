package eventself

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// fairPlayReportUseCase is "Report a problem": one form on a task and on the results.
type fairPlayReportUseCase interface {
	SendFairPlayReport(ctx context.Context, eventID, userID uuid.UUID, in eventUseCase.SendFairPlayReportInput) (eventUseCase.OwnFairPlayReportView, error)
	ListOwnFairPlayReports(ctx context.Context, eventID, userID uuid.UUID) ([]eventUseCase.OwnFairPlayReportView, error)
}

type (
	sendFairPlayReportRequest struct {
		// Kind is "problem" (it goes to the organisers) or "appeal" (against the latest decision about the team; it goes to the jury).
		Kind string `json:"Kind" binding:"required,oneof=problem appeal"`
		// ChallengeID is the task the problem is about; the platform attaches the state of its machines. Empty on the results page.
		ChallengeID uuid.UUID `json:"ChallengeID"`
		// Body is what the person writes, 1 to 2000 characters.
		Body string `json:"Body" binding:"required,max=4000"`
	}

	ownFairPlayReportResponse struct {
		ID          uuid.UUID  `json:"ID"`
		Kind        string     `json:"Kind"`
		ChallengeID *uuid.UUID `json:"ChallengeID"`
		Body        string     `json:"Body"`
		// Status is open or answered; there is one answer and no conversation.
		Status     string     `json:"Status"`
		Answer     string     `json:"Answer"`
		AnsweredAt *time.Time `json:"AnsweredAt"`
		CreatedAt  time.Time  `json:"CreatedAt"`
	}
)

func toOwnFairPlayReportResponse(v eventUseCase.OwnFairPlayReportView) ownFairPlayReportResponse {
	return ownFairPlayReportResponse{ID: v.ID, Kind: v.Kind, ChallengeID: v.ChallengeID, Body: v.Body, Status: v.Status, Answer: v.Answer, AnsweredAt: v.AnsweredAt, CreatedAt: v.CreatedAt}
}

// sendFairPlayReport godoc
// @Summary Report a problem or appeal against a decision
// @Description One form on a task and on the results. The platform attaches the team, the task and the state of its machines. A problem goes to the organisers, an appeal to the jury; each gets one answer, no conversation. A team has at most five reports waiting for an answer. A suspended or excluded team can report too.
// @Tags events-self
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body sendFairPlayReportRequest true "the report"
// @Success 200 {object} response.Response{data=ownFairPlayReportResponse}
// @Failure 409 {object} response.Response
// @Router /events/{id}/teams/fairplay/reports [post]
func (h *Handler) sendFairPlayReport(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	var req sendFairPlayReportRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.SendFairPlayReport(ctx, eventID, claims.UserID, eventUseCase.SendFairPlayReportInput{Kind: req.Kind, ChallengeID: req.ChallengeID, Body: req.Body})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toOwnFairPlayReportResponse(v))
}

// listOwnFairPlayReports godoc
// @Summary The reports of the team and their answers
// @Tags events-self
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]ownFairPlayReportResponse}
// @Router /events/{id}/teams/fairplay/reports [get]
func (h *Handler) listOwnFairPlayReports(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	items, err := h.useCase.ListOwnFairPlayReports(ctx, eventID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]ownFairPlayReportResponse, 0, len(items))
	for _, v := range items {
		out = append(out, toOwnFairPlayReportResponse(v))
	}
	response.AbortWithData(ctx, out)
}
