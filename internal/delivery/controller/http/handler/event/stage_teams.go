package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type stageTeamResponse struct {
	TeamID  uuid.UUID  `json:"TeamID"`
	Name    string     `json:"Name"`
	AddedAt time.Time  `json:"AddedAt"`
	AddedBy *uuid.UUID `json:"AddedBy" extensions:"x-nullable"`
	// ReasonCode: manual | took_part | all_of_part (translated by the screen); Note is the organizer's own text.
	ReasonCode string `json:"ReasonCode"`
	Note       string `json:"Note"`
}

type stageTeamsResponse struct {
	// Mode: 0 everybody, 1 the chosen teams.
	Mode  int16               `json:"Mode"`
	Teams []stageTeamResponse `json:"Teams"`
	// Count is how many teams the part includes now.
	Count int `json:"Count"`
}

type setStageTeamsRequest struct {
	Mode    int16       `json:"Mode"`
	TeamIDs []uuid.UUID `json:"TeamIDs"`
	Note    string      `json:"Note"`
	// Confirm accepts that teams lose a part that is open now; without it the answer is 409 stage_teams_confirm with the teams.
	Confirm bool `json:"Confirm"`
}

type copyStageTeamsRequest struct {
	FromPartID uuid.UUID `json:"FromPartID"`
	// TookPartOnly: only the teams that sent an answer in the source part; otherwise every team it includes.
	TookPartOnly bool   `json:"TookPartOnly"`
	Note         string `json:"Note"`
	Confirm      bool   `json:"Confirm"`
}

func toStageTeamsResponse(v eventUseCase.StageTeamsView) stageTeamsResponse {
	out := stageTeamsResponse{Mode: int16(v.Mode), Count: v.Count, Teams: make([]stageTeamResponse, 0, len(v.Teams))}
	for _, t := range v.Teams {
		out.Teams = append(out.Teams, stageTeamResponse{TeamID: t.TeamID, Name: t.Name, AddedAt: t.AddedAt, AddedBy: t.AddedBy, ReasonCode: t.ReasonCode, Note: t.Note})
	}
	return out
}

// getStageTeams godoc
// @Summary Who takes part in a part
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "part ID"
// @Success 200 {object} response.Response{data=stageTeamsResponse}
// @Router /events/{id}/manage/stages/{stageID}/teams [get]
func (h *Handler) getStageTeams(ctx *gin.Context) {
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetStageTeams(ctx, eventID, stageID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toStageTeamsResponse(v))
}

// setStageTeams godoc
// @Summary Choose who takes part in a part
// @Description Mode 0 is everybody (the list is cleared), mode 1 the given teams only: the others never see the part open and have no machines of it. A closed part keeps its list.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "part ID"
// @Param body body setStageTeamsRequest true "teams"
// @Success 200 {object} response.Response{data=stageTeamsResponse}
// @Router /events/{id}/manage/stages/{stageID}/teams [put]
func (h *Handler) setStageTeams(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	var req setStageTeamsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.SetStageTeams(ctx, eventID, stageID, eventUseCase.SetStageTeamsInput{Mode: eventModel.ParticipantsMode(req.Mode), TeamIDs: req.TeamIDs, Note: req.Note, Confirm: req.Confirm}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toStageTeamsResponse(v))
}

// copyStageTeams godoc
// @Summary Fill the teams of a part from another part
// @Description The list becomes the teams that took part in the source part (or every team it includes) and the part takes the chosen teams mode.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "part ID"
// @Param body body copyStageTeamsRequest true "source"
// @Success 200 {object} response.Response{data=stageTeamsResponse}
// @Router /events/{id}/manage/stages/{stageID}/teams/copy [post]
func (h *Handler) copyStageTeams(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	var req copyStageTeamsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.CopyStageTeams(ctx, eventID, stageID, eventUseCase.CopyStageTeamsInput{FromPartID: req.FromPartID, TookPartOnly: req.TookPartOnly, Note: req.Note, Confirm: req.Confirm}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toStageTeamsResponse(v))
}
