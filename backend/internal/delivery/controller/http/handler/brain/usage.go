package brain

import (
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

type (
	usageResponse struct {
		From time.Time `json:"From"`
		To   time.Time `json:"To"`
		// All: no lower bound was asked for.
		All bool `json:"All"`
		// ChatsSince is set when new chats are only known from this moment on.
		ChatsSince *time.Time             `json:"ChatsSince"`
		NewChats   int64                  `json:"NewChats"`
		Saved      int64                  `json:"Saved"`
		Authors    int64                  `json:"Authors"`
		NotSaved   []usageFailureResponse `json:"NotSaved"`
		// Models is what the models were used for; null while the connected cyber-brain tells nothing of it.
		Models *modelUsageResponse `json:"Models"`
	}

	// modelUsageResponse: Incomplete says some days of the period lost events; ReadAt is when they were last read.
	modelUsageResponse struct {
		Incomplete bool                    `json:"Incomplete"`
		ReadAt     time.Time               `json:"ReadAt"`
		Rows       []modelUsageRowResponse `json:"Rows"`
	}

	// modelUsageRowResponse is one address, role and model. Role is the key of the role, "" the model of the setting.
	// InputTokens holds CachedInputTokens too; CallsWithoutTokens are calls the server said no tokens of. Cost is the
	// sum of what the model server said, in its own unit, for CostedCalls of the calls; null when it said none.
	modelUsageRowResponse struct {
		Endpoint           string   `json:"Endpoint"`
		Role               string   `json:"Role"`
		Model              string   `json:"Model"`
		Calls              int64    `json:"Calls"`
		FailedCalls        int64    `json:"FailedCalls"`
		CallsWithoutTokens int64    `json:"CallsWithoutTokens"`
		InputTokens        int64    `json:"InputTokens"`
		CachedInputTokens  int64    `json:"CachedInputTokens"`
		OutputTokens       int64    `json:"OutputTokens"`
		Cost               *float64 `json:"Cost"`
		CostedCalls        int64    `json:"CostedCalls"`
	}

	usageFailureResponse struct {
		Code  int   `json:"Code"`
		Count int64 `json:"Count"`
	}
)

// GetBrainUsage godoc
// @Summary  Counts of the use of the assistant in a period: new chats, tasks saved from them, failed saves by reason
// @Tags     brain
// @Produce  json
// @Param    from  query     string  false  "RFC 3339; absent: all time"
// @Param    to    query     string  false  "RFC 3339; absent: now"
// @Success  200   {object}  response.Response{data=usageResponse}
// @Failure  400   {object}  response.Response
// @Router   /brain/usage [get]
func (h *Handler) usage(ctx *gin.Context) {
	var bounds [2]*time.Time
	for i, name := range []string{"from", "to"} {
		if value := ctx.Query(name); value != "" {
			parsed, err := time.Parse(time.RFC3339, value)
			if err != nil {
				response.AbortWithBadRequest(ctx, err)
				return
			}
			bounds[i] = &parsed
		}
	}
	v, err := h.useCase.Usage(ctx, bounds[0], bounds[1])
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := usageResponse{From: v.Period.From, To: v.Period.To, All: v.Period.All, ChatsSince: v.ChatsSince, NewChats: v.NewChats,
		Saved: v.Saved, Authors: v.Authors, NotSaved: make([]usageFailureResponse, 0, len(v.NotSaved))}
	for _, failure := range v.NotSaved {
		out.NotSaved = append(out.NotSaved, usageFailureResponse(failure))
	}
	if v.Models != nil {
		out.Models = modelUsageToResponse(*v.Models)
	}
	response.AbortWithData(ctx, out)
}

func modelUsageToResponse(v assistantUseCase.ModelUsageView) *modelUsageResponse {
	out := &modelUsageResponse{Incomplete: v.Incomplete, ReadAt: v.ReadAt, Rows: make([]modelUsageRowResponse, 0, len(v.Rows))}
	for _, r := range v.Rows {
		row := modelUsageRowResponse{
			Endpoint: r.Endpoint, Role: r.RoleKey, Model: r.Model, Calls: r.Calls, FailedCalls: r.FailedCalls,
			CallsWithoutTokens: r.CallsWithoutTokens, InputTokens: r.InputTokens, CachedInputTokens: r.CachedInputTokens,
			OutputTokens: r.OutputTokens, CostedCalls: r.CostedCalls,
		}
		if r.CostedCalls > 0 {
			cost := r.Cost
			row.Cost = &cost
		}
		out.Rows = append(out.Rows, row)
	}
	return out
}
