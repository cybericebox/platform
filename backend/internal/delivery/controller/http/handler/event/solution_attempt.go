package event

import (
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// listSolutionAttempts godoc
// @Summary List privileged event solution attempts
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param teamId query string false "team ID"
// @Param participantId query string false "participant ID"
// @Param challengeId query string false "event challenge ID"
// @Param correct query bool false "correctness"
// @Param from query string false "RFC3339 inclusive lower time bound"
// @Param to query string false "RFC3339 exclusive upper time bound"
// @Param cursor query string false "last solution attempt ID; an unknown ID is 400"
// @Param pageSize query int false "page size"
// @Success 200 {object} response.Response{data=pagination.CursorPage[solutionAttemptResponse]}
// @Router /events/{id}/solution-attempts [get]
func (h *Handler) listSolutionAttempts(ctx *gin.Context) {
	h.writeSolutionAttempts(ctx, true)
}

// listManageSolutionAttempts godoc
// @Summary List event solution attempts for the event's managers
// @Description The sent answers are not in the list: AnswerAvailable says whether the caller may ask for one. A search looks through the answers only for who may read them.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param teamId query string false "team ID"
// @Param participantId query string false "participant ID"
// @Param challengeId query string false "event challenge ID"
// @Param correct query bool false "correctness"
// @Param from query string false "RFC3339 inclusive lower time bound"
// @Param to query string false "RFC3339 exclusive upper time bound"
// @Param search query string false "part of a team, participant or task name, or of an answer for who may read answers"
// @Param cursor query string false "last solution attempt ID; with sortBy the NextCursor of the previous page; an unknown one is 400"
// @Param pageSize query int false "page size"
// @Param sortBy query string false "time | team | participant | challenge | result | points; anything else is 400"
// @Param sortDir query string false "asc | desc (default desc), with sortBy"
// @Success 200 {object} response.Response{data=pagination.CursorPage[solutionAttemptResponse]}
// @Router /events/{id}/manage/solution-attempts [get]
func (h *Handler) listManageSolutionAttempts(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	err := h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView)
	if err != nil && !errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()) {
		response.AbortWithError(ctx, err)
		return
	}
	h.writeSolutionAttempts(ctx, err == nil)
}

type solutionAttemptAnswerResponse struct {
	Answer string `json:"Answer"`
}

// getSolutionAttemptAnswer godoc
// @Summary The answer sent with one attempt
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param attemptID path string true "attempt ID"
// @Success 200 {object} response.Response{data=solutionAttemptAnswerResponse}
// @Failure 403 {object} response.Response
// @Failure 404 {object} response.Response
// @Router /events/{id}/manage/solution-attempts/{attemptID}/answer [get]
func (h *Handler) getSolutionAttemptAnswer(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	attemptID, err := uuid.FromString(ctx.Param("attemptID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	if err = h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answer, err := h.useCase.SolutionAttemptAnswer(ctx, eventID, attemptID, nil)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, solutionAttemptAnswerResponse{Answer: answer})
}

type solutionAttemptRightAnswerResponse struct {
	Answers []string `json:"Answers"`
}

// getSolutionAttemptRightAnswer godoc
// @Summary What was right for the team of one attempt
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param attemptID path string true "attempt ID"
// @Success 200 {object} response.Response{data=solutionAttemptRightAnswerResponse}
// @Failure 403 {object} response.Response
// @Failure 404 {object} response.Response
// @Router /events/{id}/manage/solution-attempts/{attemptID}/right-answer [get]
func (h *Handler) getSolutionAttemptRightAnswer(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	attemptID, err := uuid.FromString(ctx.Param("attemptID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	if err = h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answers, err := h.useCase.SolutionAttemptRightAnswers(ctx, eventID, attemptID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, solutionAttemptRightAnswerResponse{Answers: answers})
}

// writeSolutionAttempts answers one journal page; AnswerAvailable only
// when the caller may see the answers.
func (h *Handler) writeSolutionAttempts(ctx *gin.Context, withAnswers bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	filter, err := solutionAttemptsFilter(ctx, eventID)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	// Only who may read answers searches them: a match would tell what was typed.
	filter.Search, filter.SearchAnswers = solutionAttemptsSearch(ctx), withAnswers
	if err = solutionAttemptsPaging(ctx, &filter); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	result, err := h.useCase.ListSolutionAttempts(ctx, filter)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	items := make([]solutionAttemptResponse, 0, len(result.Items))
	for _, item := range result.Items {
		items = append(items, toSolutionAttemptResponse(item, withAnswers))
	}
	if filter.SortBy != "" {
		response.AbortWithData(
			ctx,
			pagination.NewSortedPage(items, result.NextSortCursor, result.Total),
		)
		return
	}
	response.AbortWithData(
		ctx,
		pagination.NewCursorPage(items, result.HasMore, result.NextCursor, result.Total),
	)
}

// solutionAttemptSorts are the columns the attempts log can be sorted by.
var solutionAttemptSorts = map[string]bool{
	"time":        true,
	"team":        true,
	"participant": true,
	"challenge":   true,
	"result":      true,
	"points":      true,
}

// solutionAttemptsPaging reads the page of the log: by default newest first with an id cursor; with sortBy (and
// sortDir, desc when absent) the chosen column with its own opaque cursor. Anything else is refused.
func solutionAttemptsPaging(
	ctx *gin.Context,
	filter *eventUseCase.ListSolutionAttemptsFilter,
) error {
	sortBy, sortDir := ctx.Query("sortBy"), ctx.Query("sortDir")
	if sortBy == "" {
		if sortDir != "" {
			return errors.New("sortDir needs sortBy")
		}
		page, err := utils.GetCursorPaginationParams(ctx)
		filter.Cursor, filter.PageSize = page.Cursor, page.PageSize
		return err
	}
	if !solutionAttemptSorts[sortBy] || sortDir != "" && sortDir != "asc" && sortDir != "desc" {
		return errors.New("sortBy or sortDir is not valid")
	}
	if raw := ctx.Query("pageSize"); raw != "" {
		size, err := strconv.Atoi(raw)
		if err != nil || size < 1 || size > pagination.MaxPageSize {
			return pagination.ErrInvalidPageSize
		}
		filter.PageSize = size
	}
	filter.SortBy, filter.SortDesc, filter.SortCursor = sortBy, sortDir != "asc", ctx.Query(
		"cursor",
	)
	return nil
}

// decideSolutionAttempt godoc
// @Summary Record a manual verdict for an event solution attempt
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param attemptID path string true "solution attempt ID"
// @Param body body decideSolutionAttemptRequest true "manual decision and required reason"
// @Success 200 {object} response.Response{data=solutionAttemptDecisionResponse}
// @Router /events/{id}/solution-attempts/{attemptID}/decision [patch]
func (h *Handler) decideSolutionAttempt(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	attemptID, err := uuid.FromString(ctx.Param("attemptID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	var req decideSolutionAttemptRequest
	if err = ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	decision, valid := challengeAttemptModel.ParseDecision(req.Decision)
	if !valid {
		response.AbortWithError(ctx, challengeAttemptModel.ErrDecisionInvalid.Err())
		return
	}
	v, err := h.useCase.DecideSolutionAttempt(
		ctx,
		eventID,
		attemptID,
		eventUseCase.DecideSolutionAttemptInput{
			Decision:       decision,
			Reason:         req.Reason,
			DecidedBy:      claims.UserID,
			SeenDecisionID: req.SeenDecisionID,
		},
	)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toSolutionAttemptDecisionResponse(v))
}

// solutionAttemptsFilter reads the journal filters shared by the list and the
// CSV export.
func solutionAttemptsFilter(
	ctx *gin.Context,
	eventID uuid.UUID,
) (eventUseCase.ListSolutionAttemptsFilter, error) {
	filter := eventUseCase.ListSolutionAttemptsFilter{EventID: eventID}
	var err error
	if filter.TeamID, err = optionalUUIDQuery(ctx, "teamId"); err != nil {
		return filter, err
	}
	if filter.ParticipantID, err = optionalUUIDQuery(ctx, "participantId"); err != nil {
		return filter, err
	}
	if filter.ChallengeID, err = optionalUUIDQuery(ctx, "challengeId"); err != nil {
		return filter, err
	}
	if filter.Correct, err = optionalBoolQuery(ctx, "correct"); err != nil {
		return filter, err
	}
	if filter.FromAt, err = optionalTimeQuery(ctx, "from"); err != nil {
		return filter, err
	}
	filter.ToAt, err = optionalTimeQuery(ctx, "to")
	return filter, err
}

// solutionAttemptsSearch is the text of the journal's search field, cut to a sane length.
func solutionAttemptsSearch(ctx *gin.Context) string {
	value := []rune(strings.TrimSpace(ctx.Query("search")))
	return string(value[:min(len(value), 100)])
}

func optionalUUIDQuery(ctx *gin.Context, key string) (*uuid.UUID, error) {
	value := ctx.Query(key)
	if value == "" {
		return nil, nil
	}
	id, err := uuid.FromString(value)
	if err != nil {
		return nil, err
	}
	return &id, nil
}
func optionalBoolQuery(ctx *gin.Context, key string) (*bool, error) {
	value := ctx.Query(key)
	if value == "" {
		return nil, nil
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}
func optionalTimeQuery(ctx *gin.Context, key string) (*time.Time, error) {
	value := ctx.Query(key)
	if value == "" {
		return nil, nil
	}
	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}
