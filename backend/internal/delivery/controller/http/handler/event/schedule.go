package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type eventScheduleResponse struct {
	Lifecycle lifecycleResponse    `json:"Lifecycle"`
	Parts     []eventStageResponse `json:"Parts"`
	// Version changes with the event and with any of its parts; the save sends it back.
	Version string `json:"Version"`
}

type saveScheduleRequest struct {
	// Version is the one the schedule was read with; another one answers 409 (the event was modified).
	Version    string    `json:"Version"`
	JoinPolicy int16     `json:"JoinPolicy"`
	PublishAt  time.Time `json:"PublishAt"`
	// WithdrawAt is when the event closes; null never does.
	WithdrawAt *time.Time `json:"WithdrawAt" extensions:"x-nullable"`
	// ReadyBy is optional: left out it keeps its value, null clears it.
	ReadyBy eventUseCase.OptionalTime `json:"ReadyBy" swaggertype:"string"`
	// Parts is the whole list: a part with an ID stays as sent, one without is new, a missing one is deleted.
	Parts []schedulePartRequest `json:"Parts"`
	// ConfirmRating accepts that a new weight changes the places of the teams of a part that has begun.
	ConfirmRating bool `json:"ConfirmRating"`
}

type schedulePartRequest struct {
	ID      *uuid.UUID `json:"ID" extensions:"x-nullable"`
	Name    string     `json:"Name"`
	OpensAt time.Time  `json:"OpensAt"`
	// ClosesAt null is a part with no end (the last one only).
	ClosesAt *time.Time `json:"ClosesAt" extensions:"x-nullable"`
	// StartMode: 0 by the schedule, 1 by the button.
	StartMode int16 `json:"StartMode"`
	// The fields below may be left out: an existing part keeps its value, a new one takes the default.
	CountdownSeconds    *int                       `json:"CountdownSeconds"`
	KeepReadable        *bool                      `json:"KeepReadable"`
	RatingWeight        *int                       `json:"RatingWeight"`
	LabRetentionMinutes eventUseCase.OptionalLimit `json:"LabRetentionMinutes" swaggertype:"integer"`
}

func (r saveScheduleRequest) toInput() eventUseCase.SaveScheduleInput {
	in := eventUseCase.SaveScheduleInput{Version: r.Version, JoinPolicy: eventModel.JoinPolicy(r.JoinPolicy), PublishAt: r.PublishAt,
		WithdrawAt: r.WithdrawAt, ReadyBy: r.ReadyBy, ConfirmRating: r.ConfirmRating, Parts: make([]eventUseCase.SchedulePartInput, 0, len(r.Parts))}
	for _, p := range r.Parts {
		in.Parts = append(in.Parts, eventUseCase.SchedulePartInput{ID: p.ID, Name: p.Name, OpensAt: p.OpensAt, ClosesAt: p.ClosesAt,
			StartMode: eventModel.StartMode(p.StartMode), CountdownSeconds: p.CountdownSeconds, KeepReadable: p.KeepReadable,
			RatingWeight: p.RatingWeight, LabRetentionMinutes: p.LabRetentionMinutes})
	}
	return in
}

func toEventScheduleResponse(v eventUseCase.EventScheduleView) eventScheduleResponse {
	parts := make([]eventStageResponse, 0, len(v.Parts))
	for _, part := range v.Parts {
		parts = append(parts, toEventStageResponse(part))
	}
	return eventScheduleResponse{Lifecycle: toLifecycleResponse(v.Lifecycle), Parts: parts, Version: v.Version}
}

// getSchedule godoc
// @Summary Get the whole time of an event: publication, parts, closing and the version a save sends back
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=eventScheduleResponse}
// @Router /events/{id}/manage/schedule [get]
func (h *Handler) getSchedule(ctx *gin.Context) {
	id, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetEventSchedule(ctx, id)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventScheduleResponse(view))
}

// saveSchedule godoc
// @Summary Save the whole time of an event in one transaction
// @Description Changing a time needs the right of the schedule (the route); adding or renaming a part needs the right to the tasks and deleting one the right to remove them, else 403. Only the schedule it ends up as is checked. An error about one part carries "part" (its index in Parts, or "partId" for a deleted one) and "field" in Status.Context; one about publication or closing carries "field".
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body saveScheduleRequest true "the schedule"
// @Success 200 {object} response.Response{data=eventScheduleResponse}
// @Router /events/{id}/manage/schedule [put]
func (h *Handler) saveSchedule(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	id, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req saveScheduleRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SaveEventSchedule(ctx, id, req.toInput(), claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventScheduleResponse(view))
}
