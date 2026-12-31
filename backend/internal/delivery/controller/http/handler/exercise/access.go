package exercise

import (
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const exerciseAccessKey = "exerciseAccess"

func actorFrom(ctx *gin.Context) (exerciseUseCase.Actor, bool) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return exerciseUseCase.Actor{}, false
	}
	return exerciseUseCase.Actor{UserID: claims.UserID}, true
}

// requireAuthor lets through who may create tasks somewhere (RequireAuthor): exercises.write or an owner/manager of
// an event. It guards the editor settings that are not about one task.
func (h *Handler) requireAuthor(ctx *gin.Context) {
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	if err := h.useCase.RequireAuthor(ctx, actor); err != nil {
		response.AbortWithError(ctx, err)
	}
}

// authorize applies the exercise policy for one action on the :id exercise
// and keeps the outcome for the handler (published-only readers).
func (h *Handler) authorize(action exerciseUseCase.Action) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		id, ok := parseExerciseID(ctx)
		if !ok {
			return
		}
		actor, ok := actorFrom(ctx)
		if !ok {
			return
		}
		access, err := h.useCase.AuthorizeExercise(ctx, actor, id, action)
		if err != nil {
			response.AbortWithError(ctx, err)
			return
		}
		ctx.Set(exerciseAccessKey, access)
	}
}

func accessFrom(ctx *gin.Context) exerciseUseCase.Access {
	if value, ok := ctx.Get(exerciseAccessKey); ok {
		if access, ok := value.(exerciseUseCase.Access); ok {
			return access
		}
	}
	return exerciseUseCase.Access{}
}

// maxEventFilter caps the event filter (a table filter, not a bulk export).
const maxEventFilter = 100

// applyVisibilityQuery reads the W4 list filters (scope, event,
// infrastructure). event may repeat and/or be comma-separated; duplicates
// collapse.
func applyVisibilityQuery(ctx *gin.Context, f *exerciseUseCase.ExercisesFilter) bool {
	f.Scope = ctx.Query("scope")
	f.Infrastructure = ctx.Query("infrastructure")
	f.Fits = queryList(ctx, "suitability")
	for _, fit := range f.Fits {
		if !exerciseModel.Fit(fit).Valid() {
			response.AbortWithBadRequest(ctx, errors.New("suitability must be competition or not_for_events"))
			return false
		}
	}
	seen := map[uuid.UUID]bool{}
	for _, value := range ctx.QueryArray("event") {
		for raw := range strings.SplitSeq(value, ",") {
			raw = strings.TrimSpace(raw)
			if raw == "" {
				continue
			}
			id, err := uuid.FromString(raw)
			if err != nil {
				response.AbortWithBadRequest(ctx, err)
				return false
			}
			if !seen[id] {
				seen[id] = true
				f.EventIDs = append(f.EventIDs, id)
			}
		}
	}
	if len(f.EventIDs) > maxEventFilter {
		response.AbortWithBadRequest(ctx, fmt.Errorf("at most %d events", maxEventFilter))
		return false
	}
	return true
}

// maxAuthorFilter caps the author filter (a table filter).
const maxAuthorFilter = 100

// queryList reads a list query parameter that may repeat and/or be comma-separated, trimmed, empty values and
// duplicates dropped.
func queryList(ctx *gin.Context, name string) []string {
	seen := map[string]bool{}
	var out []string
	for _, value := range ctx.QueryArray(name) {
		for raw := range strings.SplitSeq(value, ",") {
			if raw = strings.TrimSpace(raw); raw != "" && !seen[raw] {
				seen[raw] = true
				out = append(out, raw)
			}
		}
	}
	return out
}

// applyTableQuery reads the catalog table filters of an offset page: statuses (status, repeated), tags with all
// of (withTag) and none of (withoutTag), authors (author ids), the average difficulty range (difficultyMin,
// difficultyMax: levels 1..5) and levels (difficulty, any of them).
func applyTableQuery(ctx *gin.Context, f *exerciseUseCase.ExercisesFilter) bool {
	f.Statuses = queryList(ctx, "status")
	f.TagsAll = queryList(ctx, "withTag")
	f.TagsNone = queryList(ctx, "withoutTag")
	f.OpenTo = queryList(ctx, "openTo")
	for _, recipient := range f.OpenTo {
		if recipient != exerciseUseCase.OpenToEvents && recipient != exerciseUseCase.OpenToNobody {
			response.AbortWithBadRequest(ctx, errors.New("openTo must be events or none"))
			return false
		}
	}
	authors := queryList(ctx, "author")
	if len(authors) > maxAuthorFilter {
		response.AbortWithBadRequest(ctx, fmt.Errorf("at most %d authors", maxAuthorFilter))
		return false
	}
	for _, raw := range authors {
		id, err := uuid.FromString(raw)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return false
		}
		f.AuthorIDs = append(f.AuthorIDs, id)
	}
	for _, raw := range queryList(ctx, "difficulty") {
		level, err := strconv.Atoi(raw)
		if err != nil || level < 1 || level > 5 {
			response.AbortWithBadRequest(ctx, errors.New("difficulty must be a difficulty level from 1 to 5"))
			return false
		}
		f.Difficulties = append(f.Difficulties, level)
	}
	for _, bound := range []struct {
		name  string
		value *int
	}{{"difficultyMin", &f.DifficultyMin}, {"difficultyMax", &f.DifficultyMax}} {
		raw := ctx.Query(bound.name)
		if raw == "" {
			continue
		}
		level, err := strconv.Atoi(raw)
		if err != nil || level < 1 || level > 5 {
			response.AbortWithBadRequest(ctx, fmt.Errorf("%s must be a difficulty level from 1 to 5", bound.name))
			return false
		}
		*bound.value = level
	}
	if f.DifficultyMin > 0 && f.DifficultyMax > 0 && f.DifficultyMin > f.DifficultyMax {
		response.AbortWithBadRequest(ctx, errors.New("difficultyMin must not exceed difficultyMax"))
		return false
	}
	return true
}

// access godoc
// @Summary  What the caller may do in the exercises app
// @Tags     exercises
// @Produce  json
// @Param    event  query  string  false  "the event the person came from: listed when they may create modules there"
// @Success  200  {object}  response.Response{data=accessSummaryResponse}
// @Router   /exercises/access [get]
func (h *Handler) access(ctx *gin.Context) {
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	// ?event= is the event the person came from.
	var asked []uuid.UUID
	if id, parseErr := uuid.FromString(ctx.Query("event")); parseErr == nil {
		asked = append(asked, id)
	}
	summary, err := h.useCase.GetAccessSummary(ctx, actor, asked...)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := accessSummaryResponse{IsAdmin: summary.IsAdmin, CanCreateCatalog: summary.CanCreateCatalog, CanPublish: summary.CanPublish,
		CanDelete: summary.CanDelete, CanExport: summary.CanExport, CanImport: summary.CanImport, HasModuleGrants: summary.HasModuleGrants, Events: make([]accessEventResponse, 0, len(summary.Events))}
	for _, e := range summary.Events {
		out.Events = append(out.Events, accessEventResponse(e))
	}
	response.AbortWithData(ctx, out)
}

// propose godoc
// @Summary  Offer the published version of an own module to all events
// @Tags     exercises
// @Accept   json
// @Produce  json
// @Param    id    path  string          true  "exercise ID"
// @Param    body  body  proposeRequest  false "note for the reviewer"
// @Success  200  {object}  response.Response{data=proposalResponse}
// @Router   /exercises/{id}/proposals [post]
func (h *Handler) propose(ctx *gin.Context) {
	id, ok := parseExerciseID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	var req proposeRequest
	if ctx.Request.ContentLength != 0 {
		if err := ctx.ShouldBindJSON(&req); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	p, err := h.useCase.ProposeExercise(ctx, actor, id, req.Note)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, proposalToResponse(p))
}

// listProposals godoc
// @Summary  Catalog proposals (admin review)
// @Tags     exercises
// @Produce  json
// @Param    status  query  string  false  "pending | approved | returned | rejected | withdrawn"
// @Success  200  {object}  response.Response{data=[]proposalResponse}
// @Router   /exercises/proposals [get]
func (h *Handler) listProposals(ctx *gin.Context) {
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	items, err := h.useCase.ListProposals(ctx, actor, ctx.Query("status"))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]proposalResponse, 0, len(items))
	for _, p := range items {
		out = append(out, proposalToResponse(p))
	}
	response.AbortWithData(ctx, out)
}

func parseProposalID(ctx *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.FromString(ctx.Param("proposalID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, false
	}
	return id, true
}

// approveProposal godoc
// @Summary  Accept a proposal: all events get the offered version
// @Tags     exercises
// @Accept   json
// @Produce  json
// @Param    proposalID  path  string                  true  "proposal ID"
// @Param    body        body  approveProposalRequest  true  "note"
// @Success  200  {object}  response.Response{data=proposalResponse}
// @Router   /exercises/proposals/{proposalID}/approve [post]
func (h *Handler) approveProposal(ctx *gin.Context) {
	proposalID, ok := parseProposalID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	var req approveProposalRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	p, err := h.useCase.ApproveProposal(ctx, actor, proposalID, req.Note)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, proposalToResponse(p))
}

// rejectProposal godoc
// @Summary  Reject a proposal
// @Tags     exercises
// @Accept   json
// @Produce  json
// @Param    proposalID  path  string                 true  "proposal ID"
// @Param    body        body  rejectProposalRequest  false "note"
// @Success  200  {object}  response.Response{data=proposalResponse}
// @Router   /exercises/proposals/{proposalID}/reject [post]
func (h *Handler) rejectProposal(ctx *gin.Context) {
	proposalID, ok := parseProposalID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	var req rejectProposalRequest
	if ctx.Request.ContentLength != 0 {
		if err := ctx.ShouldBindJSON(&req); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	p, err := h.useCase.RejectProposal(ctx, actor, proposalID, req.Note)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, proposalToResponse(p))
}

// returnProposal godoc
// @Summary  Return a proposal with remarks
// @Tags     exercises
// @Accept   json
// @Produce  json
// @Param    proposalID  path  string                 true  "proposal ID"
// @Param    body        body  rejectProposalRequest  true  "remarks (required)"
// @Success  200  {object}  response.Response{data=proposalResponse}
// @Router   /exercises/proposals/{proposalID}/return [post]
func (h *Handler) returnProposal(ctx *gin.Context) {
	proposalID, actor, ok := proposalAndActor(ctx)
	if !ok {
		return
	}
	var req rejectProposalRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	p, err := h.useCase.ReturnProposal(ctx, actor, proposalID, req.Note)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, proposalToResponse(p))
}

// withdrawProposal godoc
// @Summary  Withdraw an own open proposal
// @Tags     exercises
// @Produce  json
// @Param    proposalID  path  string  true  "proposal ID"
// @Success  200  {object}  response.Response{data=proposalResponse}
// @Router   /exercises/proposals/{proposalID}/withdraw [post]
func (h *Handler) withdrawProposal(ctx *gin.Context) {
	proposalID, actor, ok := proposalAndActor(ctx)
	if !ok {
		return
	}
	p, err := h.useCase.WithdrawProposal(ctx, actor, proposalID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, proposalToResponse(p))
}

// proposalChanges godoc
// @Summary  What the offered version changes against the one all events have
// @Tags     exercises
// @Produce  json
// @Param    proposalID  path  string  true  "proposal ID"
// @Success  200  {object}  response.Response{data=versionChangesResponse}
// @Router   /exercises/proposals/{proposalID}/changes [get]
func (h *Handler) proposalChanges(ctx *gin.Context) {
	proposalID, actor, ok := proposalAndActor(ctx)
	if !ok {
		return
	}
	changes, err := h.useCase.ProposalChanges(ctx, actor, proposalID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, changesToResponse(changes))
}

// sharing godoc
// @Summary  Whether all events have the module, and the history of the proposals (author and who decides)
// @Tags     exercises
// @Produce  json
// @Param    id  path  string  true  "exercise ID"
// @Success  200  {object}  response.Response{data=sharingResponse}
// @Router   /exercises/{id}/sharing [get]
func (h *Handler) sharing(ctx *gin.Context) {
	id, ok := parseExerciseID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetSharing(ctx, actor, id)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, sharingToResponse(view))
}

// takeBack godoc
// @Summary  Take the module back from all events (author or who decides)
// @Tags     exercises
// @Produce  json
// @Param    id    path  string           true   "exercise ID"
// @Param    body  body  takeBackRequest  false  "why: required from who is not the author"
// @Success  200  {object}  response.Response
// @Router   /exercises/{id}/sharing/all-events [delete]
func (h *Handler) takeBack(ctx *gin.Context) {
	id, ok := parseExerciseID(ctx)
	if !ok {
		return
	}
	actor, ok := actorFrom(ctx)
	if !ok {
		return
	}
	// The author sends nothing; who decides on proposals says why.
	var body takeBackRequest
	if ctx.Request.ContentLength != 0 {
		if err := ctx.ShouldBindJSON(&body); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	if err := h.useCase.TakeBackFromAllEvents(ctx, actor, id, body.Note); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

func proposalAndActor(ctx *gin.Context) (uuid.UUID, exerciseUseCase.Actor, bool) {
	proposalID, ok := parseProposalID(ctx)
	if !ok {
		return uuid.Nil, exerciseUseCase.Actor{}, false
	}
	actor, ok := actorFrom(ctx)
	return proposalID, actor, ok
}
