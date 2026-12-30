package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func stageKindPtr(v *int16) *eventModel.StageKind {
	if v == nil {
		return nil
	}
	k := eventModel.StageKind(*v)
	return &k
}

func startModePtr(v *int16) *eventModel.StartMode {
	if v == nil {
		return nil
	}
	m := eventModel.StartMode(*v)
	return &m
}

type eventStageResponse struct {
	LabRetentionMinutes *int32    `json:"LabRetentionMinutes" extensions:"x-nullable"`
	ID                  uuid.UUID `json:"ID"`
	Name                string    `json:"Name"`
	OpensAt             time.Time `json:"OpensAt"`
	// ClosesAt is null for a last part with no end: it stays open until the event closes.
	ClosesAt *time.Time `json:"ClosesAt" extensions:"x-nullable"`
	// Kind: 0 tasks, 1 attack-defense (not playable yet). StartMode: 0 by the schedule, 1 by the button.
	Kind             int16      `json:"Kind"`
	StartMode        int16      `json:"StartMode"`
	StartedAt        *time.Time `json:"StartedAt"`
	PlannedOpensAt   *time.Time `json:"PlannedOpensAt"`
	PlannedClosesAt  *time.Time `json:"PlannedClosesAt"`
	CountdownSeconds int        `json:"CountdownSeconds"`
	KeepReadable     bool       `json:"KeepReadable"`
	// RatingWeight is the weight of the part in the overall rating of the event (0..100, 0 keeps the part out).
	RatingWeight int `json:"RatingWeight"`
	// State is computed from time: upcoming | open | closed.
	State string `json:"State"`
	// First and Last mark the stage’s place in time order. All stages have independent dates.
	First bool `json:"First"`
	Last  bool `json:"Last"`
	// DeployLeadMinutes is the lead the platform computes for the labs that open with this stage: their deploy
	// starts that long before OpensAt (0 when unknown).
	DeployLeadMinutes int `json:"DeployLeadMinutes"`
}

type createEventStageRequest struct {
	LabRetentionMinutes *int32     `json:"LabRetentionMinutes"`
	Name                string     `json:"Name"`
	OpensAt             time.Time  `json:"OpensAt"`
	ClosesAt            *time.Time `json:"ClosesAt" extensions:"x-nullable"`
	// Kind, StartMode, CountdownSeconds and KeepReadable are optional (see the stage response).
	Kind             int16 `json:"Kind"`
	StartMode        int16 `json:"StartMode"`
	CountdownSeconds *int  `json:"CountdownSeconds"`
	KeepReadable     *bool `json:"KeepReadable"`
	RatingWeight     *int  `json:"RatingWeight"`
}

type updateEventStageRequest struct {
	LabRetentionMinutes eventUseCase.OptionalLimit `json:"LabRetentionMinutes" swaggertype:"integer"`
	Name                *string                    `json:"Name"`
	OpensAt             *time.Time                 `json:"OpensAt"`
	ClosesAt            *time.Time                 `json:"ClosesAt"`
	Kind                *int16                     `json:"Kind"`
	StartMode           *int16                     `json:"StartMode"`
	CountdownSeconds    *int                       `json:"CountdownSeconds"`
	KeepReadable        *bool                      `json:"KeepReadable"`
	// RatingWeight may change at any time; in a part that has begun it needs ConfirmRating (409 71195 without it).
	RatingWeight  *int `json:"RatingWeight"`
	ConfirmRating bool `json:"ConfirmRating"`
	// NoEnd takes the end of the part away; only the last part may be without one.
	NoEnd bool `json:"NoEnd"`
	// CloseNow ends an open stage now (Close now).
	CloseNow bool `json:"CloseNow"`
}

type setEventExerciseStageRequest struct {
	// StageID null puts the set back on the whole event.
	StageID *uuid.UUID `json:"StageID"`
}

func toEventStageResponse(v eventUseCase.EventStageView) eventStageResponse {
	return eventStageResponse{LabRetentionMinutes: v.LabRetentionMinutes, ID: v.ID, Name: v.Name, OpensAt: v.OpensAt, ClosesAt: v.ClosesAt, Kind: int16(v.Kind), StartMode: int16(v.StartMode), StartedAt: v.StartedAt, PlannedOpensAt: v.PlannedOpensAt, PlannedClosesAt: v.PlannedClosesAt, CountdownSeconds: v.CountdownSeconds, KeepReadable: v.KeepReadable, RatingWeight: v.RatingWeight, State: string(v.State), First: v.First, Last: v.Last, DeployLeadMinutes: v.DeployLeadMinutes}
}

// listEventStages godoc
// @Summary List the stages of an event with their computed state
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]eventStageResponse}
// @Router /events/{id}/manage/stages [get]
func (h *Handler) listEventStages(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	items, err := h.useCase.ListEventStages(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]eventStageResponse, 0, len(items))
	for _, item := range items {
		out = append(out, toEventStageResponse(item))
	}
	response.AbortWithData(ctx, out)
}

// createEventStage godoc
// @Summary Add a stage to an event
// @Description The event starts when its first part opens and ends when its last one closes. Parts follow one another without overlap, between publication and closing; only the last one may have no end. Other parts keep their dates.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body createEventStageRequest true "stage"
// @Success 200 {object} response.Response{data=eventStageResponse}
// @Router /events/{id}/manage/stages [post]
func (h *Handler) createEventStage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req createEventStageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.CreateEventStage(ctx, eventID, eventUseCase.CreateStageInput{LabRetentionMinutes: req.LabRetentionMinutes, Name: req.Name, OpensAt: req.OpensAt, ClosesAt: req.ClosesAt, Kind: eventModel.StageKind(req.Kind), StartMode: eventModel.StartMode(req.StartMode), CountdownSeconds: req.CountdownSeconds, KeepReadable: req.KeepReadable, RatingWeight: req.RatingWeight})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventStageResponse(view))
}

func parseStageParams(ctx *gin.Context) (eventID, stageID uuid.UUID, ok bool) {
	eventID, ok = parseEventID(ctx)
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	stageID, err := uuid.FromString(ctx.Param("stageID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, uuid.Nil, false
	}
	return eventID, stageID, true
}

// updateEventStage godoc
// @Summary Update a stage by what its state allows
// @Description Upcoming: everything. Open: name, KeepReadable and ClosesAt (in the future), or CloseNow. Closed: only the name. NoEnd takes the end away (last part only). Errors: stage_closed_locked, stage_opened_locked.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "stage ID"
// @Param body body updateEventStageRequest true "changes"
// @Success 200 {object} response.Response{data=eventStageResponse}
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/stages/{stageID} [put]
func (h *Handler) updateEventStage(ctx *gin.Context) {
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	var req updateEventStageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdateEventStage(ctx, eventID, stageID, eventUseCase.UpdateStageInput{LabRetentionMinutes: req.LabRetentionMinutes, Name: req.Name, OpensAt: req.OpensAt, ClosesAt: req.ClosesAt, Kind: stageKindPtr(req.Kind), StartMode: startModePtr(req.StartMode), CountdownSeconds: req.CountdownSeconds, KeepReadable: req.KeepReadable, RatingWeight: req.RatingWeight, ConfirmRating: req.ConfirmRating, CloseNow: req.CloseNow, NoEnd: req.NoEnd})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventStageResponse(view))
}

// deleteEventStage godoc
// @Summary Delete an upcoming stage that holds no sets; the only part of an event stays
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "stage ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/stages/{stageID} [delete]
func (h *Handler) deleteEventStage(ctx *gin.Context) {
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	if err := h.useCase.DeleteEventStage(ctx, eventID, stageID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// setEventExerciseStage godoc
// @Summary Attach an exercise set to a stage (or to the whole event)
// @Description Before a stage opens everything is free; once it has opened nothing is moved out of it (stage_opened_locked) and a closed stage accepts nothing new (stage_closed_locked).
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param exerciseID path string true "event exercise attachment ID"
// @Param body body setEventExerciseStageRequest true "stage"
// @Success 200 {object} response.Response{data=eventExerciseResponse}
// @Router /events/{id}/manage/exercises/{exerciseID}/stage [put]
func (h *Handler) setEventExerciseStage(ctx *gin.Context) {
	eventID, exerciseID, _, ok := parseEventExerciseParams(ctx)
	if !ok {
		return
	}
	var req setEventExerciseStageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SetEventExerciseStage(ctx, eventID, exerciseID, req.StageID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventExerciseResponse(view))
}
