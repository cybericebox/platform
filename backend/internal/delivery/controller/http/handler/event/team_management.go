package event

import (
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type createManagedTeamRequest struct {
	Name      string         `json:"Name"`
	CaptainID uuid.UUID      `json:"CaptainID"`
	Fields    map[string]any `json:"Fields"`
}

type updateManagedTeamRequest struct {
	Name   string `json:"Name"`
	Hidden bool   `json:"Hidden"`
	// Fields omitted keeps the team's extra field answers.
	Fields map[string]any `json:"Fields"`
}

func parseManagedTeamID(ctx *gin.Context) (uuid.UUID, uuid.UUID, bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	teamID, err := uuid.FromString(ctx.Param("teamID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, uuid.Nil, false
	}
	return eventID, teamID, true
}

// @Summary Read-only team profile for organizers: roster, captain, status, answers and results
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Success 200 {object} response.Response{data=teamProfileResponse}
// @Router /events/{id}/manage/teams/{teamID} [get]
func (h *Handler) getTeamProfile(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	profile, err := h.useCase.GetTeamProfile(ctx, eventID, teamID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	team, ok := h.shownTeam(ctx, eventID, profile.Team)
	if !ok {
		return
	}
	out := teamProfileResponse{Team: team}
	if profile.Results != nil {
		results := toManageResultsTeamResponse(*profile.Results)
		out.Results = &results
	}
	response.AbortWithData(ctx, out)
}

// shownTeam is a team as this caller may see it: without the personal-data key the addresses are masked and the sensitive
// answers are left out. Every answer that carries one team goes through it, after a change as well as on a read. false:
// the error is sent and the handler stops.
func (h *Handler) shownTeam(ctx *gin.Context, eventID uuid.UUID, team eventUseCase.TeamView) (teamResponse, bool) {
	private, ok := h.seesPersonalData(ctx, eventID)
	if !ok {
		return teamResponse{}, false
	}
	teams := []teamResponse{toTeamResponse(team)}
	maskTeamEmails(private, teams)
	if !h.redactSensitive(ctx, eventID, private, nil, teams) {
		return teamResponse{}, false
	}
	return teams[0], true
}

// respondTeam answers a change with the team as the caller may see it.
func (h *Handler) respondTeam(ctx *gin.Context, eventID uuid.UUID, team eventUseCase.TeamView) {
	if shown, ok := h.shownTeam(ctx, eventID, team); ok {
		response.AbortWithData(ctx, shown)
	}
}

// @Summary Create an event team as moderator
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param body body createManagedTeamRequest true "team fields"
// @Success 200 {object} response.Response{data=teamResponse}
// @Router /events/{id}/manage/teams [post]
func (h *Handler) createManagedTeam(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req createManagedTeamRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	team, err := h.useCase.CreateManagedTeam(ctx, eventID, eventUseCase.CreateManagedTeamInput{Name: req.Name, CaptainID: req.CaptainID, Fields: req.Fields})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	audit.AddCreated(ctx, "team", team.ID.String())
	h.respondTeam(ctx, eventID, team)
}

// @Summary Update an event team as moderator
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param body body updateManagedTeamRequest true "team fields"
// @Success 200 {object} response.Response{data=teamResponse}
// @Router /events/{id}/manage/teams/{teamID} [put]
func (h *Handler) updateManagedTeam(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	var req updateManagedTeamRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	// Without the personal-data key the sensitive answers are not shown: they stay as stored.
	unseen, ok := h.unseenKeys(ctx, eventID, true)
	if !ok || !h.allowSeenValues(ctx, eventID, true, req.Fields) {
		return
	}
	team, err := h.useCase.UpdateManagedTeam(ctx, eventID, teamID, eventUseCase.UpdateManagedTeamInput{Name: req.Name, Hidden: req.Hidden, Fields: req.Fields, Unseen: unseen})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	h.respondTeam(ctx, eventID, team)
}

// @Summary Delete an event team as moderator
// @Tags events
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/teams/{teamID} [delete]
func (h *Handler) deleteManagedTeam(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	if err := h.useCase.DeleteManagedTeam(ctx, eventID, teamID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// assignParticipantToTeam godoc
// @Summary Assign an event participant to a team
// @Tags events
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param userID path string true "participant user ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/teams/{teamID}/members/{userID} [post]
func (h *Handler) assignParticipantToTeam(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	userID, err := uuid.FromString(ctx.Param("userID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err = h.useCase.AssignParticipantToTeam(ctx, eventID, teamID, userID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// @Summary Remove a non-captain participant from an event team
// @Tags events
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param userID path string true "participant user ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/teams/{teamID}/members/{userID} [delete]
func (h *Handler) removeParticipantFromTeam(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	userID, err := uuid.FromString(ctx.Param("userID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err = h.useCase.RemoveParticipantFromTeam(ctx, eventID, teamID, userID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// @Summary Transfer event team captaincy as moderator
// @Tags events
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param userID path string true "new captain participant user ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/teams/{teamID}/captain/{userID} [put]
func (h *Handler) transferManagedTeamCaptaincy(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	userID, err := uuid.FromString(ctx.Param("userID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err = h.useCase.TransferManagedTeamCaptaincy(ctx, eventID, teamID, userID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// setTeamAdmission godoc
// @Summary Set the moderator's manual admission of an event team
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param body body setTeamAdmissionRequest true "manual admission"
// @Success 200 {object} response.Response{data=teamResponse}
// @Router /events/{id}/manage/teams/{teamID}/admission [put]
func (h *Handler) setTeamAdmission(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	var req setTeamAdmissionRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	team, err := h.useCase.SetTeamAdmission(ctx, eventID, teamID, req.AdmittedManually)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	h.respondTeam(ctx, eventID, team)
}

// setTeamHidden godoc
// @Summary Hide an event team from the results or show it again
// @Description Presentation only: hidden teams are absent from the scoreboard, live screen, solve counters and solver lists, and do not lower other teams' dynamic points. The moderators team is always hidden and answers 403.
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param body body setTeamHiddenRequest true "hidden flag and an optional reason, kept in the event journal"
// @Success 200 {object} response.Response{data=teamResponse}
// @Router /events/{id}/manage/teams/{teamID}/hidden [put]
func (h *Handler) setTeamHidden(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	var req setTeamHiddenRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	team, err := h.useCase.SetTeamHidden(ctx, eventID, teamID, req.Hidden, req.Reason)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	h.respondTeam(ctx, eventID, team)
}

// getListColumns godoc
// @Summary Get the shared extra-field column layout of a moderation list
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param list path string true "participants or teams"
// @Success 200 {object} response.Response{data=listColumnsDTO}
// @Router /events/{id}/manage/list-columns/{list} [get]
func (h *Handler) getListColumns(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	list := ctx.Param("list")
	columns, err := h.useCase.GetListColumns(ctx, eventID, list)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toListColumnsDTO(list, columns))
}

// putListColumns godoc
// @Summary Replace the shared extra-field column layout of a moderation list
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param list path string true "participants or teams"
// @Param body body listColumnsDTO true "ordered columns"
// @Success 200 {object} response.Response{data=listColumnsDTO}
// @Router /events/{id}/manage/list-columns/{list} [put]
func (h *Handler) putListColumns(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req listColumnsDTO
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	list := ctx.Param("list")
	columns := make([]eventUseCase.ListColumnView, 0, len(req.Columns))
	for _, column := range req.Columns {
		columns = append(columns, eventUseCase.ListColumnView{Key: column.Key, Visible: column.Visible})
	}
	saved, err := h.useCase.PutListColumns(ctx, eventID, list, columns, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toListColumnsDTO(list, saved))
}

// formManagedTeam godoc
// formTeamsRequest is what the organizer was asked about and chose; the server counts again and refuses when it differs.
type formTeamsRequest struct {
	// Teams is how many open rosters the question counted.
	Teams int `json:"Teams"`
	// Outside are the teams outside the size limits the question named.
	Outside []uuid.UUID `json:"Outside"`
	// AdmitOutside fixes and admits those too.
	AdmitOutside bool `json:"AdmitOutside"`
}

type formTeamsResponse struct {
	Fixed   int `json:"Fixed"`
	Skipped int `json:"Skipped"`
}

// @Summary Fix the roster of every team of the event
// @Description From then on participants cannot change those teams. Teams outside the size limits are left open unless AdmitOutside, which also admits them by hand. A question whose numbers are no longer true is refused.
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param body body formTeamsRequest true "the question and the choice"
// @Success 200 {object} response.Response{data=formTeamsResponse}
// @Router /events/{id}/manage/teams/roster [post]
func (h *Handler) formManagedTeams(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	h.formTeams(ctx, eventID, nil)
}

// @Summary Fix the roster of one team
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param body body formTeamsRequest true "the question and the choice"
// @Success 200 {object} response.Response{data=formTeamsResponse}
// @Router /events/{id}/manage/teams/{teamID}/roster [post]
func (h *Handler) formManagedTeam(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	h.formTeams(ctx, eventID, &teamID)
}

func (h *Handler) formTeams(ctx *gin.Context, eventID uuid.UUID, teamID *uuid.UUID) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req formTeamsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	result, err := h.useCase.FormManagedTeams(ctx, eventID, claims.UserID, eventUseCase.FormTeamsInput{TeamID: teamID, Teams: req.Teams, Outside: req.Outside, AdmitOutside: req.AdmitOutside})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, formTeamsResponse{Fixed: result.Fixed, Skipped: result.Skipped})
}
