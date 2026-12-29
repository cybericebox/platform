package event

import (
	"errors"
	"math"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type stageTeamResponse struct {
	TeamID  uuid.UUID  `json:"TeamID"`
	Name    string     `json:"Name"`
	AddedAt time.Time  `json:"AddedAt"`
	AddedBy *uuid.UUID `json:"AddedBy" extensions:"x-nullable"`
	// ReasonCode: manual | took_part | all_of_part | top_of_rating (translated by the screen); Note is the organizer's own text.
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
	// ReasonCode: manual (default) | top_of_rating (the teams come from the preview of the rating).
	ReasonCode string `json:"ReasonCode"`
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

type ratingPreviewTeamResponse struct {
	Place  int32     `json:"Place"`
	TeamID uuid.UUID `json:"TeamID"`
	Name   string    `json:"Name"`
	Rating float64   `json:"Rating"`
	// Points are the points of the team in the source part (0 for the rating of the whole event).
	Points int64 `json:"Points"`
}

type ratingPreviewResponse struct {
	FromPartID *uuid.UUID `json:"FromPartID" extensions:"x-nullable"`
	// Teams are the first places asked for (or every team from the minimal rating).
	Teams []ratingPreviewTeamResponse `json:"Teams"`
	// TiedAtBoundary names the teams just outside the first places with a rating equal to the last team inside; nothing is decided for them.
	TiedAtBoundary []ratingPreviewTeamResponse `json:"TiedAtBoundary"`
	// Total is how many counted teams the source ranks.
	Total int `json:"Total"`
	// ResultsFrozen: the results the participants see are frozen; this list is as of now, not as of the freeze.
	ResultsFrozen bool `json:"ResultsFrozen"`
}

func toRatingPreviewTeams(items []eventUseCase.RatingPreviewTeamView) []ratingPreviewTeamResponse {
	out := make([]ratingPreviewTeamResponse, 0, len(items))
	for _, item := range items {
		out = append(out, ratingPreviewTeamResponse{Place: item.Place, TeamID: item.TeamID, Name: item.Name, Rating: item.Rating, Points: item.Points})
	}
	return out
}

// previewStageTeams godoc
// @Summary Preview who goes on from the rating
// @Description The first N places of the overall rating of the event (from empty or "event") or of one part (from = the part ID), or the teams from a minimal rating. Places are unambiguous (equal rating: the earlier last solve first); the teams just outside the cut with a rating equal to the last one inside are only named in TiedAtBoundary. Reads the live rating and writes nothing: apply the list through PUT with ReasonCode top_of_rating.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param stageID path string true "part ID (the part that will take the teams)"
// @Param from query string false "event (default) or the ID of a part"
// @Param top query int false "the first N places"
// @Param min_rating query number false "every team with this rating or more (0..100)"
// @Param took_part query bool false "the teams that sent an answer in the part from (no top or min_rating)"
// @Success 200 {object} response.Response{data=ratingPreviewResponse}
// @Router /events/{id}/manage/stages/{stageID}/teams/preview [get]
func (h *Handler) previewStageTeams(ctx *gin.Context) {
	eventID, stageID, ok := parseStageParams(ctx)
	if !ok {
		return
	}
	in := eventUseCase.RatingPreviewInput{}
	if from := ctx.Query("from"); from != "" && from != "event" {
		id, err := uuid.FromString(from)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
		in.FromPartID = &id
	}
	if raw := ctx.Query("top"); raw != "" {
		top, err := strconv.Atoi(raw)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
		in.Top = top
	}
	if raw := ctx.Query("min_rating"); raw != "" {
		value, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(value) {
			response.AbortWithBadRequest(ctx, errors.New("min_rating is not a number"))
			return
		}
		in.MinRating = &value
	}
	in.TookPart = ctx.Query("took_part") == "true"
	v, err := h.useCase.PreviewStageTeamsFromRating(ctx, eventID, stageID, in)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, ratingPreviewResponse{FromPartID: v.FromPartID, Teams: toRatingPreviewTeams(v.Teams), TiedAtBoundary: toRatingPreviewTeams(v.TiedAtBoundary), Total: v.Total, ResultsFrozen: v.ResultsFrozen})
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
	v, err := h.useCase.SetStageTeams(ctx, eventID, stageID, eventUseCase.SetStageTeamsInput{Mode: eventModel.ParticipantsMode(req.Mode), TeamIDs: req.TeamIDs, Note: req.Note, Confirm: req.Confirm, ReasonCode: req.ReasonCode}, claims.UserID)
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
