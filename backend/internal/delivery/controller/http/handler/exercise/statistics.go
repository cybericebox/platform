package exercise

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

type moduleStatisticsResponse struct {
	Events      int                             `json:"Events"`
	Teams       int64                           `json:"Teams"`
	LastUsedAt  *time.Time                      `json:"LastUsedAt"`
	SolvedAll   *int64                          `json:"SolvedAll"`
	SolvedAllOf *int64                          `json:"SolvedAllOf"`
	Tasks       []moduleTaskStatisticsResponse  `json:"Tasks"`
	EventList   []moduleStatisticsEventResponse `json:"EventList"`
	OtherEvents int                             `json:"OtherEvents"`
}

type moduleTaskStatisticsResponse struct {
	Name               string `json:"Name"`
	Level              string `json:"Level"`
	Shown              bool   `json:"Shown"`
	Teams              int64  `json:"Teams"`
	Solved             int64  `json:"Solved"`
	Attempts           int64  `json:"Attempts"`
	Hinted             int64  `json:"Hinted"`
	MedianSolveSeconds *int64 `json:"MedianSolveSeconds"`
}

type moduleStatisticsEventResponse struct {
	ID      uuid.UUID `json:"ID"`
	Name    string    `json:"Name"`
	StartAt time.Time `json:"StartAt"`
}

func statisticsToResponse(s exerciseUseCase.ModuleStatistics) moduleStatisticsResponse {
	out := moduleStatisticsResponse{Events: s.Events, Teams: s.Teams, LastUsedAt: s.LastUsedAt, OtherEvents: s.OtherEvents,
		SolvedAll: s.SolvedAll, SolvedAllOf: s.SolvedAllOf,
		Tasks:     make([]moduleTaskStatisticsResponse, 0, len(s.Tasks)),
		EventList: make([]moduleStatisticsEventResponse, 0, len(s.EventList))}
	for _, task := range s.Tasks {
		out.Tasks = append(out.Tasks, moduleTaskStatisticsResponse(task))
	}
	for _, event := range s.EventList {
		out.EventList = append(out.EventList, moduleStatisticsEventResponse(event))
	}
	return out
}

// statistics godoc
// @Summary  What the events made of the module: its tasks (figures from 5 counted teams) and the events the caller may see
// @Tags     exercises
// @Produce  json
// @Param    id  path  string  true  "exercise ID"
// @Success  200  {object}  response.Response{data=moduleStatisticsResponse}
// @Failure  403  {object}  response.Response
// @Failure  404  {object}  response.Response
// @Router   /exercises/{id}/statistics [get]
func (h *Handler) statistics(ctx *gin.Context) {
	id, ok := parseExerciseID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	stats, err := h.useCase.GetModuleStatistics(ctx, actor, id)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, statisticsToResponse(stats))
}
