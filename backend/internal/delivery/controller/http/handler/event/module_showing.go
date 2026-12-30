package event

import (
	"encoding/json"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
)

type showingRequest struct {
	// OpenMode: 0 at the start (of the part or the event), 1 at OpenAt, 2 by the button, 3 OpenAfterSeconds after the
	// start, 4 not chosen (the module never shows).
	OpenMode int16 `json:"OpenMode" enums:"0,1,2,3,4"`
	// OpenAt is required for OpenMode 1 and refused otherwise.
	OpenAt *time.Time `json:"OpenAt"`
	// OpenAfterSeconds is required for OpenMode 3 and refused otherwise.
	OpenAfterSeconds *int32 `json:"OpenAfterSeconds"`
	// CloseAt or CloseAfterSeconds (after the module showed) or neither: to the end of the event.
	CloseAt           *time.Time `json:"CloseAt"`
	CloseAfterSeconds *int32     `json:"CloseAfterSeconds"`
	// ShownBeforeOpen: before its opening the module is shown by name with a lock and its time (false: it appears at
	// the opening). Left out: stays.
	ShownBeforeOpen *bool `json:"ShownBeforeOpen"`
	// KeptAfterClose: after its end it stays readable (true), disappears (false) or follows its part (null). Left out:
	// stays.
	KeptAfterClose json.RawMessage `json:"KeptAfterClose" swaggertype:"boolean"`
}

// keptAfterClose reads the setting that may be left out, null or a boolean.
func (r showingRequest) keptAfterClose() (eventExerciseModel.OptionalBool, error) {
	if len(r.KeptAfterClose) == 0 {
		return eventExerciseModel.OptionalBool{}, nil
	}
	var value *bool
	if err := json.Unmarshal(r.KeptAfterClose, &value); err != nil {
		return eventExerciseModel.OptionalBool{}, err
	}
	return eventExerciseModel.OptionalBool{Set: true, Value: value}, nil
}

func (r showingRequest) showing() (eventExerciseModel.Showing, error) {
	kept, err := r.keptAfterClose()
	if err != nil {
		return eventExerciseModel.Showing{}, err
	}
	return eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenMode(r.OpenMode), OpenAt: r.OpenAt, OpenAfterSeconds: r.OpenAfterSeconds,
		CloseAt: r.CloseAt, CloseAfterSeconds: r.CloseAfterSeconds, ShownBeforeOpen: r.ShownBeforeOpen, KeptAfterClose: kept}, nil
}

type moduleShowingResponse struct {
	// Modules is every active module of the event; Unscheduled the ones nobody chose a time for.
	Modules     int      `json:"Modules"`
	Unscheduled []string `json:"Unscheduled"`
	Started     bool     `json:"Started"`
	Finished    bool     `json:"Finished"`
	// Visible modules now; NextShowAt the first planned one; AwaitingButton: one waits for a button.
	Visible        int        `json:"Visible"`
	NextShowAt     *time.Time `json:"NextShowAt" extensions:"x-nullable"`
	AwaitingButton bool       `json:"AwaitingButton"`
	// Empty is the first part, started or starting within a day, with no task to see; null when there is none.
	Empty *emptyOpeningResponse `json:"Empty" extensions:"x-nullable"`
}

type emptyOpeningResponse struct {
	// PartID is null for an event without parts; PartName may be empty.
	PartID   *string   `json:"PartID" extensions:"x-nullable"`
	PartName string    `json:"PartName"`
	Since    time.Time `json:"Since"`
	// Reason: no_modules, not_chosen, later (the first tasks show at OpensAt), by_button, hidden.
	Reason  string     `json:"Reason" enums:"no_modules,not_chosen,later,by_button,hidden"`
	OpensAt *time.Time `json:"OpensAt" extensions:"x-nullable"`
	// ModuleIDs are the modules that cause it; empty when there are none.
	ModuleIDs []string `json:"ModuleIDs"`
}

type hintsSwitchResponse struct {
	// Enabled of the WithHints tasks show their hints.
	WithHints int `json:"WithHints"`
	Enabled   int `json:"Enabled"`
}

type setHintsRequest struct {
	Enabled *bool `json:"Enabled" binding:"required"`
}

// getModuleShowing godoc
// @Summary Which modules never show and whether participants see any
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=moduleShowingResponse}
// @Router /events/{id}/manage/showing [get]
func (h *Handler) getModuleShowing(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetModuleShowing(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := moduleShowingResponse{Modules: view.Modules, Unscheduled: make([]string, 0, len(view.Unscheduled)), Started: view.Started,
		Finished: view.Finished, Visible: view.Visible, NextShowAt: view.NextShowAt, AwaitingButton: view.AwaitingButton}
	for _, id := range view.Unscheduled {
		out.Unscheduled = append(out.Unscheduled, id.String())
	}
	if empty := view.Empty; empty != nil {
		row := emptyOpeningResponse{PartName: empty.PartName, Since: empty.Since, Reason: empty.Reason, OpensAt: empty.OpensAt,
			ModuleIDs: make([]string, 0, len(empty.ModuleIDs))}
		if empty.PartID != nil {
			id := empty.PartID.String()
			row.PartID = &id
		}
		for _, id := range empty.ModuleIDs {
			row.ModuleIDs = append(row.ModuleIDs, id.String())
		}
		out.Empty = &row
	}
	response.AbortWithData(ctx, out)
}

// bulkSetEventExerciseShowing godoc
// @Summary Set when 1..200 modules show and until when, in one operation
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body bulkExerciseShowingRequest true "modules and setting"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/exercises/bulk/showing [put]
func (h *Handler) bulkSetEventExerciseShowing(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req bulkExerciseShowingRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	showing, err := req.showing()
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if _, err = h.useCase.SetModulesShowing(ctx, eventID, req.ExerciseIDs, showing); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// getEventHints godoc
// @Summary State of the one switch of hints
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=hintsSwitchResponse}
// @Router /events/{id}/manage/hints [get]
func (h *Handler) getEventHints(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetEventHints(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, hintsSwitchResponse{WithHints: view.WithHints, Enabled: view.Enabled})
}

// setEventHints godoc
// @Summary Switch the hints of every task that has them
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body setHintsRequest true "on or off"
// @Success 200 {object} response.Response{data=hintsSwitchResponse}
// @Router /events/{id}/manage/hints [put]
func (h *Handler) setEventHints(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req setHintsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SetEventHints(ctx, eventID, *req.Enabled)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, hintsSwitchResponse{WithHints: view.WithHints, Enabled: view.Enabled})
}
