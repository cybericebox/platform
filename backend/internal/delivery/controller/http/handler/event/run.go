package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/runstream"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type runPressPreviewResponse struct {
	// T0 is when everything would open if the button were pressed now.
	T0 time.Time `json:"T0"`
	// EndKeepDuration is the end when the duration is kept (the default); EndKeepEnd when the end time is kept.
	EndKeepDuration *time.Time `json:"EndKeepDuration" extensions:"x-nullable"`
	EndKeepEnd      *time.Time `json:"EndKeepEnd" extensions:"x-nullable"`
	// ShiftSeconds is how far the start moves against the plan (negative: earlier).
	ShiftSeconds int64 `json:"ShiftSeconds"`
}

type runPartResponse struct {
	// PartID is null for the event itself.
	PartID    *uuid.UUID `json:"PartID" extensions:"x-nullable"`
	Name      string     `json:"Name"`
	Kind      int16      `json:"Kind"`
	StartMode int16      `json:"StartMode"`
	// Phase: waiting (by the button, not pressed) | upcoming | countdown | open | closed.
	Phase            string     `json:"Phase"`
	StartAt          time.Time  `json:"StartAt"`
	EndAt            *time.Time `json:"EndAt" extensions:"x-nullable"`
	StartedAt        *time.Time `json:"StartedAt" extensions:"x-nullable"`
	PlannedStartAt   *time.Time `json:"PlannedStartAt" extensions:"x-nullable"`
	PlannedEndAt     *time.Time `json:"PlannedEndAt" extensions:"x-nullable"`
	CountdownSeconds int        `json:"CountdownSeconds"`
	// Press is set while the button can be pressed.
	Press *runPressPreviewResponse `json:"Press" extensions:"x-nullable"`
	// CanCancel: pressed, and more than a second is left before T0 by the database clock.
	CanCancel bool `json:"CanCancel"`
}

type runReadinessResponse struct {
	Ready            bool `json:"Ready"`
	UnpublishedTasks int  `json:"UnpublishedTasks"`
	// UnpublishedTaskNames are the names of those tasks (at most 20).
	UnpublishedTaskNames []string `json:"UnpublishedTaskNames"`
	StandsNotReady       int      `json:"StandsNotReady"`
	Teams                []string `json:"Teams"`
}

type runStateResponse struct {
	// Now is the clock of the database; the page counts the countdown by it.
	Now       time.Time            `json:"Now"`
	Event     runPartResponse      `json:"Event"`
	Parts     []runPartResponse    `json:"Parts"`
	Readiness runReadinessResponse `json:"Readiness"`
	// ReservationConflict: the laboratory has no room for the schedule the event has now (a start the sync could not repair).
	ReservationConflict bool `json:"ReservationConflict"`
}

type pressRunRequest struct {
	PartID *uuid.UUID `json:"PartID"`
	// KeepEnd keeps the end time; the default keeps the duration.
	KeepEnd bool `json:"KeepEnd"`
	// StartAnyway starts although machines are not ready (logged).
	StartAnyway bool `json:"StartAnyway"`
}

type runPartRequest struct {
	PartID *uuid.UUID `json:"PartID"`
}

type extendRunRequest struct {
	PartID  *uuid.UUID `json:"PartID"`
	Minutes int        `json:"Minutes"`
}

func toRunPartResponse(v eventUseCase.RunPartView) runPartResponse {
	out := runPartResponse{PartID: v.PartID, Name: v.Name, Kind: int16(v.Kind), StartMode: int16(v.StartMode), Phase: string(v.Phase), StartAt: v.StartAt,
		EndAt: v.EndAt, StartedAt: v.StartedAt, PlannedStartAt: v.PlannedStartAt, PlannedEndAt: v.PlannedEndAt, CountdownSeconds: v.CountdownSeconds, CanCancel: v.CanCancel}
	if v.Press != nil {
		out.Press = &runPressPreviewResponse{T0: v.Press.T0, EndKeepDuration: v.Press.EndKeepDuration, EndKeepEnd: v.Press.EndKeepEnd, ShiftSeconds: int64(v.Press.Shift / time.Second)}
	}
	return out
}

func toRunStateResponse(v eventUseCase.RunStateView) runStateResponse {
	out := runStateResponse{Now: v.Now, Event: toRunPartResponse(v.Event), Parts: make([]runPartResponse, 0, len(v.Parts)),
		ReservationConflict: v.ReservationConflict, Readiness: runReadinessResponse{Ready: v.Readiness.Ready, UnpublishedTasks: v.Readiness.UnpublishedTasks, UnpublishedTaskNames: v.Readiness.UnpublishedTaskNames, StandsNotReady: v.Readiness.StandsNotReady, Teams: v.Readiness.Teams}}
	for _, p := range v.Parts {
		out.Parts = append(out.Parts, toRunPartResponse(p))
	}
	return out
}

// getRun godoc
// @Summary Run state of the event: the start by the button and the parts
// @Description The event and each part with their phase, the clock of the database, the readiness of machines and tasks, and, while the button can be pressed, both ends the press would give (keeping the duration or keeping the end time).
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=runStateResponse}
// @Router /events/{id}/manage/run [get]
func (h *Handler) getRun(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetRunState(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toRunStateResponse(v))
}

// pressRun godoc
// @Summary Press the start button of the event or of a part
// @Description T0 is the database clock plus the countdown; it overwrites the planned start, which is kept. The end keeps the duration unless KeepEnd. A second press while T0 is set returns the same T0. Machines or tasks that are not ready refuse the press with the list (run_not_ready) unless StartAnyway.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body pressRunRequest true "press"
// @Success 200 {object} response.Response{data=runStateResponse}
// @Router /events/{id}/manage/run/start [post]
func (h *Handler) pressRun(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req pressRunRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.PressRun(ctx, eventID, eventUseCase.RunPressInput{PartID: req.PartID, KeepEnd: req.KeepEnd, StartAnyway: req.StartAnyway}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toRunStateResponse(v))
}

// cancelRun godoc
// @Summary Take the press back
// @Description Allowed only while more than a second is left before T0 by the database clock; the planned start and end come back.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body runPartRequest true "event or part"
// @Success 200 {object} response.Response{data=runStateResponse}
// @Router /events/{id}/manage/run/start/cancel [post]
func (h *Handler) cancelRun(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req runPartRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.CancelRun(ctx, eventID, eventUseCase.RunPartInput{PartID: req.PartID}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toRunStateResponse(v))
}

// extendRun godoc
// @Summary Move the end of the event or of a part later
// @Description Minutes 1..720. A longer window the laboratory cannot hold is refused (run_no_capacity) and nothing changes.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body extendRunRequest true "extension"
// @Success 200 {object} response.Response{data=runStateResponse}
// @Router /events/{id}/manage/run/extend [post]
func (h *Handler) extendRun(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req extendRunRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.ExtendRun(ctx, eventID, eventUseCase.RunExtendInput{PartID: req.PartID, Minutes: req.Minutes}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toRunStateResponse(v))
}

// finishRun godoc
// @Summary Finish the running event now
// @Description The finish is the clock of the server; answers in flight count, later ones are refused. Only while the event runs (409 otherwise). A second call after a finish by hand changes nothing. There is no way back.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Success 200 {object} response.Response{data=runStateResponse}
// @Router /events/{id}/manage/run/finish [post]
func (h *Handler) finishRun(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.FinishRun(ctx.Request.Context(), eventID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toRunStateResponse(v))
}

// liveRun godoc
// @Summary Stream the changes of the run of the event
// @Description A signal only: "run-changed" with a revision and the clock of the database, at once and then each time the run changes. Read the run state again when it comes. One poller per event reads the revision; a client never polls the database.
// @Tags events
// @Produce text/event-stream
// @Param id path string true "event ID"
// @Success 200 {string} string "SSE run-changed events"
// @Router /events/{id}/manage/run/live [get]
func (h *Handler) liveRun(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	watcher, ok := h.useCase.(runstream.Watcher)
	if !ok {
		response.AbortWithNotFound(ctx)
		return
	}
	runstream.Serve(ctx, watcher, eventID, claims.UserID)
}
