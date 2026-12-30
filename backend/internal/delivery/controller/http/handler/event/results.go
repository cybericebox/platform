package event

import (
	"encoding/csv"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
	"github.com/cybericebox/platform/backend/pkg/tools"
)

type resultsFreezeStateResponse struct {
	Enabled  bool       `json:"Enabled"`
	FrozenAt *time.Time `json:"FrozenAt"`
	FinishAt *time.Time `json:"FinishAt"`
	OpenedAt *time.Time `json:"OpenedAt"`
	Active   bool       `json:"Active"`
}

func toResultsFreezeStateResponse(v eventUseCase.ResultsFreezeView) resultsFreezeStateResponse {
	return resultsFreezeStateResponse{Enabled: v.Enabled, FrozenAt: v.FrozenAt, FinishAt: v.FinishAt, OpenedAt: v.OpenedAt, Active: v.Active}
}

type manageResultsTeamResponse struct {
	Rank       *int32    `json:"Rank"`
	TeamID     uuid.UUID `json:"TeamID"`
	Name       string    `json:"Name"`
	RealName   string    `json:"RealName"`
	Pseudonym  *string   `json:"Pseudonym"`
	Individual bool      `json:"Individual"`
	Hidden     bool      `json:"Hidden"`
	// Moderators marks the always hidden team of the event managers (no name).
	Moderators  bool       `json:"Moderators"`
	Admitted    bool       `json:"Admitted"`
	Points      int64      `json:"Points"`
	Solved      int64      `json:"Solved"`
	LastSolveAt *time.Time `json:"LastSolveAt"`
	Hints       int64      `json:"Hints"`
	HintPoints  int64      `json:"HintPoints"`
	// Solves are the team's solved challenges in solve order.
	Solves []manageResultsSolveResponse `json:"Solves"`
}

type manageResultsSolveResponse struct {
	ChallengeID   uuid.UUID `json:"ChallengeID"`
	ChallengeName string    `json:"ChallengeName"`
	Points        int32     `json:"Points"`
	SolvedAt      time.Time `json:"SolvedAt"`
	FirstBlood    bool      `json:"FirstBlood"`
}

type manageResultsCountsResponse struct {
	Ranked      int `json:"Ranked"`
	Hidden      int `json:"Hidden"`
	NotAdmitted int `json:"NotAdmitted"`
}

type manageResultsResponse struct {
	Revision        int64                       `json:"Revision"`
	GeneratedAt     time.Time                   `json:"GeneratedAt"`
	Freeze          resultsFreezeStateResponse  `json:"Freeze"`
	ParticipantsSee bool                        `json:"ParticipantsSee"`
	Counts          manageResultsCountsResponse `json:"Counts"`
	Teams           []manageResultsTeamResponse `json:"Teams"`
}

type resultsSettingsRequest struct {
	ScoreboardVisibility eventConfigModel.Visibility `json:"ScoreboardVisibility"`
	FreezeEnabled        bool                        `json:"FreezeEnabled"`
	FreezeMinutes        int32                       `json:"FreezeMinutes"`
	// FreezeStartMode: before_finish (FreezeMinutes before the end) | at_time (at FreezeAt, the only way for an event
	// without an end). Optional, as is FreezeAt: omitted keeps the current value.
	FreezeStartMode *eventConfigModel.FreezeStartMode `json:"FreezeStartMode" binding:"omitempty,oneof=before_finish at_time" swaggertype:"string" enums:"before_finish,at_time" default:"before_finish"`
	FreezeAt        *time.Time                        `json:"FreezeAt"`
	// New fields are optional so a legacy client cannot reset saved freeze behavior or authored content.
	FreezeEndMode     *eventConfigModel.FreezeEndMode `json:"FreezeEndMode" binding:"omitempty,oneof=at_finish manual" swaggertype:"string" enums:"at_finish,manual" default:"at_finish"`
	FreezeBannerText  *string                         `json:"FreezeBannerText" maxLength:"280"`
	FreezeBannerLevel *siteBannerModel.Level          `json:"FreezeBannerLevel" binding:"omitempty,oneof=info warning critical" swaggertype:"string" enums:"info,warning,critical" default:"warning"`
	// LiveFreeze is optional: omitted keeps the current value (W9 owns its UI).
	LiveFreeze *bool `json:"LiveFreeze"`
	// What participants see; each is optional (omitted keeps the current value) and takes effect at once.
	// SolvesVisibility: names (who solved a task, when, and the number) | count (the number of teams only) | hidden.
	SolvesVisibility *eventConfigModel.SolvesVisibility `json:"SolvesVisibility" binding:"omitempty,oneof=names count hidden" swaggertype:"string" enums:"names,count,hidden" default:"names"`
	// ShowLastAnswer: a team is shown its last answer to a task, the attempts used and who solved it.
	ShowLastAnswer *bool `json:"ShowLastAnswer"`
	// TeamDetail is the earlier form of ShowLastAnswer (minimal: hidden), read only without it.
	TeamDetail *eventConfigModel.TeamDetail `json:"TeamDetail" binding:"omitempty,oneof=minimal normal full" swaggertype:"string" enums:"minimal,normal,full"`
}

type resultsSettingsResponse struct {
	ScoreboardVisibility eventConfigModel.Visibility      `json:"ScoreboardVisibility"`
	FreezeEnabled        bool                             `json:"FreezeEnabled"`
	FreezeMinutes        int32                            `json:"FreezeMinutes"`
	FreezeStartMode      eventConfigModel.FreezeStartMode `json:"FreezeStartMode" swaggertype:"string" enums:"before_finish,at_time"`
	FreezeAt             *time.Time                       `json:"FreezeAt"`
	FreezeEndMode        eventConfigModel.FreezeEndMode   `json:"FreezeEndMode" swaggertype:"string" enums:"at_finish,manual" default:"at_finish"`
	FreezeBannerText     string                           `json:"FreezeBannerText" maxLength:"280"`
	FreezeBannerLevel    siteBannerModel.Level            `json:"FreezeBannerLevel" swaggertype:"string" enums:"info,warning,critical" default:"warning"`
	LiveFreeze           bool                             `json:"LiveFreeze"`
	ChartEnabled         bool                             `json:"ChartEnabled"`
	ChartTeams           int32                            `json:"ChartTeams"`
	RowsLimit            *int32                           `json:"RowsLimit"`
	OpenedAt             *time.Time                       `json:"OpenedAt"`
	// NoticeSentAt: when the notice "the results are published" was sent; null: not sent. NoticeRecipients: how many
	// people it reaches.
	NoticeSentAt     *time.Time                        `json:"NoticeSentAt"`
	NoticeRecipients int                               `json:"NoticeRecipients"`
	Freeze           resultsFreezeStateResponse        `json:"Freeze"`
	SolvesVisibility eventConfigModel.SolvesVisibility `json:"SolvesVisibility" swaggertype:"string" enums:"names,count,hidden" default:"names"`
	ShowLastAnswer   bool                              `json:"ShowLastAnswer"`
	// The settings below are gone and answer fixed values, for screens that still read them.
	ShowOwnPoints bool                        `json:"ShowOwnPoints"`
	ResultsDetail string                      `json:"ResultsDetail" enums:"full"`
	TeamDetail    eventConfigModel.TeamDetail `json:"TeamDetail" swaggertype:"string" enums:"minimal,normal"`
}

func toResultsSettingsResponse(v eventUseCase.ResultsSettingsView) resultsSettingsResponse {
	return resultsSettingsResponse{ScoreboardVisibility: v.ScoreboardVisibility, FreezeEnabled: v.FreezeEnabled, FreezeStartMode: v.FreezeStartMode.OrDefault(), FreezeAt: v.FreezeAt, FreezeMinutes: v.FreezeMinutes, FreezeEndMode: v.FreezeEndMode.OrDefault(), LiveFreeze: v.LiveFreeze,
		FreezeBannerText: v.FreezeBannerText, FreezeBannerLevel: eventConfigModel.FreezeBannerLevelOrDefault(v.FreezeBannerLevel),
		ChartEnabled: true, ChartTeams: eventConfigModel.ResultsChartTeams, OpenedAt: v.OpenedAt, NoticeSentAt: v.NoticeSentAt, NoticeRecipients: v.NoticeRecipients, Freeze: toResultsFreezeStateResponse(v.Freeze),
		SolvesVisibility: v.SolvesVisibility.OrDefault(), ShowLastAnswer: v.ShowLastAnswer,
		ShowOwnPoints: true, ResultsDetail: "full", TeamDetail: eventConfigModel.TeamDetailFor(v.ShowLastAnswer)}
}

type resultsOpenedRequest struct {
	Opened bool `json:"Opened"`
}

type annulSolveRequest struct {
	TeamID      uuid.UUID `json:"TeamID" binding:"required"`
	ChallengeID uuid.UUID `json:"ChallengeID" binding:"required"`
	Reason      string    `json:"Reason"`
}

type annulSolveResponse struct {
	TeamID      uuid.UUID `json:"TeamID"`
	ChallengeID uuid.UUID `json:"ChallengeID"`
	Rejected    int       `json:"Rejected"`
}

// getManageResults godoc
// @Summary Moderators' live results: every team, hidden and not admitted ones marked
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=manageResultsResponse}
// @Router /events/{id}/manage/results [get]
func (h *Handler) getManageResults(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetManageResults(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := manageResultsResponse{Revision: v.Revision, GeneratedAt: v.GeneratedAt, Freeze: toResultsFreezeStateResponse(v.Freeze), ParticipantsSee: v.ParticipantsSee,
		Counts: manageResultsCountsResponse{Ranked: v.Counts.Ranked, Hidden: v.Counts.Hidden, NotAdmitted: v.Counts.NotAdmitted}, Teams: make([]manageResultsTeamResponse, 0, len(v.Teams))}
	for _, team := range v.Teams {
		out.Teams = append(out.Teams, toManageResultsTeamResponse(team))
	}
	response.AbortWithData(ctx, out)
}

func toManageResultsTeamResponse(team eventUseCase.ManageResultsTeamView) manageResultsTeamResponse {
	solves := make([]manageResultsSolveResponse, 0, len(team.Solves))
	for _, solve := range team.Solves {
		solves = append(solves, manageResultsSolveResponse{ChallengeID: solve.ChallengeID, ChallengeName: solve.ChallengeName, Points: solve.Points, SolvedAt: solve.SolvedAt, FirstBlood: solve.FirstBlood})
	}
	return manageResultsTeamResponse{Rank: team.Rank, TeamID: team.TeamID, Name: team.Name, RealName: team.RealName, Pseudonym: team.Pseudonym,
		Individual: team.Individual, Hidden: team.Hidden, Moderators: team.Moderators, Admitted: team.Admitted, Points: team.Points, Solved: team.Solved, LastSolveAt: team.LastSolveAt,
		Hints: team.Hints, HintPoints: team.HintPoints, Solves: solves}
}

// exportManageResults godoc
// @Summary Export the moderators' live results as CSV (UTF-8 with BOM)
// @Tags events
// @Produce text/csv
// @Param id path string true "event ID"
// @Success 200 {string} string "CSV"
// @Router /events/{id}/manage/results/export.csv [get]
func (h *Handler) exportManageResults(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetManageResults(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	w := startCSV(ctx, "results")
	_ = w.Write([]string{usertext.ColPlace, usertext.ColName, usertext.ColRealName, usertext.ColAlias, usertext.ColPoints, usertext.ColSolved, usertext.ColLastSolveUTC, usertext.ColHidden, usertext.ColAdmitted})
	for _, team := range v.Teams {
		if team.Moderators {
			continue
		}
		rank, pseudonym := "", ""
		if team.Rank != nil {
			rank = strconv.Itoa(int(*team.Rank))
		}
		if team.Pseudonym != nil {
			pseudonym = *team.Pseudonym
		}
		_ = w.Write([]string{rank, csvText(team.Name), csvText(team.RealName), csvText(pseudonym), strconv.FormatInt(team.Points, 10), strconv.FormatInt(team.Solved, 10),
			csvTime(team.LastSolveAt), yesNo(team.Hidden), yesNo(team.Admitted)})
	}
	w.Flush()
}

// getResultsSettings godoc
// @Summary Read the results page settings and the freeze state
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=resultsSettingsResponse}
// @Router /events/{id}/manage/results-settings [get]
func (h *Handler) getResultsSettings(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetResultsSettings(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, v.UpdatedAt)
	response.AbortWithData(ctx, toResultsSettingsResponse(v))
}

// updateResultsSettings godoc
// @Summary Save the results visibility, freeze, chart and rows settings
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body resultsSettingsRequest true "results settings"
// @Success 200 {object} response.Response{data=resultsSettingsResponse}
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/results-settings [put]
func (h *Handler) updateResultsSettings(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req resultsSettingsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	in := eventConfigModel.ResultsSettings{FreezeEnabled: req.FreezeEnabled, FreezeMinutes: req.FreezeMinutes}
	if req.LiveFreeze == nil || req.FreezeEndMode == nil || req.FreezeBannerText == nil || req.FreezeBannerLevel == nil ||
		req.SolvesVisibility == nil || req.ShowLastAnswer == nil || req.FreezeStartMode == nil {
		current, err := h.useCase.GetResultsSettings(ctx, eventID)
		if err != nil {
			response.AbortWithError(ctx, err)
			return
		}
		in.LiveFreeze = current.LiveFreeze
		in.FreezeEndMode = current.FreezeEndMode
		in.FreezeBannerText = current.FreezeBannerText
		in.FreezeBannerLevel = current.FreezeBannerLevel
		in.FreezeStartMode, in.FreezeAt = current.FreezeStartMode, current.FreezeAt
		in.SolvesVisibility, in.TeamDetail = current.SolvesVisibility, eventConfigModel.TeamDetailFor(current.ShowLastAnswer)
	}
	if req.SolvesVisibility != nil {
		in.SolvesVisibility = *req.SolvesVisibility
	}
	if req.TeamDetail != nil {
		in.TeamDetail = eventConfigModel.TeamDetailFor(req.TeamDetail.ShowsLastAnswer())
	}
	if req.ShowLastAnswer != nil {
		in.TeamDetail = eventConfigModel.TeamDetailFor(*req.ShowLastAnswer)
	}
	// A client that sends the start mode sends the time with it (null: none).
	if req.FreezeStartMode != nil {
		in.FreezeStartMode, in.FreezeAt = *req.FreezeStartMode, req.FreezeAt
	}
	if req.LiveFreeze != nil {
		in.LiveFreeze = *req.LiveFreeze
	}
	if req.FreezeEndMode != nil {
		in.FreezeEndMode = *req.FreezeEndMode
	}
	if req.FreezeBannerText != nil {
		in.FreezeBannerText = *req.FreezeBannerText
	}
	if req.FreezeBannerLevel != nil {
		in.FreezeBannerLevel = *req.FreezeBannerLevel
	}
	v, err := h.useCase.UpdateResultsSettings(ctx, eventID, req.ScoreboardVisibility, in, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, v.UpdatedAt)
	response.AbortWithData(ctx, toResultsSettingsResponse(v))
}

// sendResultsNotice godoc
// @Summary Send the notice that the results are published
// @Description Once per event, after the finish and while participants see the results: hidden or still frozen results answer 409. A second call changes nothing.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=resultsSettingsResponse}
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/results/notice [post]
func (h *Handler) sendResultsNotice(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.SendResultsNotice(ctx.Request.Context(), eventID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, v.UpdatedAt)
	response.AbortWithData(ctx, toResultsSettingsResponse(v))
}

// setResultsOpened godoc
// @Summary Open the results (Open results) or restore the freeze
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body resultsOpenedRequest true "opened"
// @Success 200 {object} response.Response{data=resultsSettingsResponse}
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/results/opened [put]
func (h *Handler) setResultsOpened(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req resultsOpenedRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.SetResultsOpened(ctx, eventID, req.Opened, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, v.UpdatedAt)
	response.AbortWithData(ctx, toResultsSettingsResponse(v))
}

// annulSolve godoc
// @Summary Annul a team's solve of one challenge: reject every accepted attempt in one transaction
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body annulSolveRequest true "team, event challenge and required reason"
// @Success 200 {object} response.Response{data=annulSolveResponse}
// @Router /events/{id}/manage/solution-attempts/annul [post]
func (h *Handler) annulSolve(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req annulSolveRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.AnnulSolve(ctx, eventID, req.TeamID, req.ChallengeID, req.Reason, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, annulSolveResponse{TeamID: v.TeamID, ChallengeID: v.ChallengeID, Rejected: v.Rejected})
}

// exportSolutionAttempts godoc
// @Summary Export the filtered attempts journal as CSV (UTF-8 with BOM)
// @Tags events
// @Produce text/csv
// @Param id path string true "event ID"
// @Param teamId query string false "team ID"
// @Param participantId query string false "participant ID"
// @Param challengeId query string false "event challenge ID"
// @Param correct query bool false "correctness"
// @Param from query string false "RFC3339 inclusive lower time bound"
// @Param to query string false "RFC3339 exclusive upper time bound"
// @Success 200 {string} string "CSV"
// @Router /events/{id}/manage/solution-attempts/export.csv [get]
func (h *Handler) exportSolutionAttempts(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	filter, err := solutionAttemptsFilter(ctx, eventID)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	filter.PageSize = pagination.MaxPageSize
	// The file holds the answers, so its rows may be searched by them.
	filter.Search, filter.SearchAnswers = solutionAttemptsSearch(ctx), true
	// The first page is read before the header so an error is still JSON.
	page, err := h.useCase.ListSolutionAttempts(ctx, filter)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	w := startCSV(ctx, "attempts")
	_ = w.Write([]string{usertext.ColTimeUTC, usertext.ColTask, usertext.ColTeam, usertext.ColParticipant, usertext.ColAnswer, usertext.ColAutoCheck, usertext.ColDecision, usertext.ColCredited, usertext.ColDecisionReason})
	for {
		for _, item := range page.Items {
			reason := ""
			if item.DecisionReason != nil {
				reason = *item.DecisionReason
			}
			_ = w.Write([]string{item.ReceivedAt.UTC().Format(time.RFC3339), csvText(item.ChallengeName), csvText(item.TeamName), csvText(item.ParticipantName), csvText(item.Answer),
				yesNo(item.AutomaticCorrect), item.Decision.String(), yesNo(item.Correct), csvText(reason)})
		}
		if !page.HasMore {
			break
		}
		filter.Cursor = page.NextCursor
		if page, err = h.useCase.ListSolutionAttempts(ctx, filter); err != nil {
			// Headers are sent: end the file visibly incomplete.
			_ = w.Write([]string{"# export interrupted"})
			break
		}
	}
	w.Flush()
}

// startCSV sends the CSV download headers and the UTF-8 BOM (Excel reads
// Cyrillic correctly only with it).
func startCSV(ctx *gin.Context, name string) *csv.Writer {
	download.ExtendDeadline(ctx)
	ctx.Header("Content-Type", "text/csv; charset=utf-8")
	ctx.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-%s.csv"`, name, time.Now().UTC().Format("20060102-1504")))
	ctx.Header("Cache-Control", "private, no-store")
	ctx.Status(http.StatusOK)
	_, _ = ctx.Writer.Write([]byte{0xEF, 0xBB, 0xBF})
	return csv.NewWriter(ctx.Writer)
}

// csvText neutralizes spreadsheet formulas in user-controlled text.
func csvText(value string) string { return tools.CSVText(value) }

func csvTime(value *time.Time) string {
	if value == nil {
		return ""
	}
	return value.UTC().Format(time.RFC3339)
}

func yesNo(value bool) string {
	if value {
		return usertext.Yes
	}
	return usertext.No
}
