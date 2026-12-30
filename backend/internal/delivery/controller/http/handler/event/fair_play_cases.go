package event

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// fairPlayUseCase is the cases of fair play: read by organisers with the sensitive analytics, decided by the jury.
type fairPlayUseCase interface {
	ListFairPlayCases(ctx context.Context, eventID uuid.UUID, f eventUseCase.FairPlayCaseFilter, limit int) ([]eventUseCase.FairPlayCaseView, error)
	ListFairPlayCasesPage(ctx context.Context, eventID uuid.UUID, q eventUseCase.FairPlayTableQuery) ([]eventUseCase.FairPlayCaseView, int64, error)
	GetFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	DecideFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	ReviseFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	OpenFairPlayCase(ctx context.Context, eventID uuid.UUID, in eventUseCase.OpenFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	FairPlayTasks(ctx context.Context, eventID uuid.UUID) ([]eventUseCase.FairPlayCaseTaskView, error)
	FairPlayTeams(ctx context.Context, eventID uuid.UUID) ([]eventUseCase.FairPlayTaskView, error)
}

type (
	fairPlayTeamResponse struct {
		ID   uuid.UUID `json:"ID"`
		Role string    `json:"Role"`
		Name string    `json:"Name"`
	}

	fairPlayCaseResponse struct {
		ID     uuid.UUID `json:"ID"`
		Rule   string    `json:"Rule"`
		Level  string    `json:"Level"`
		Status string    `json:"Status"`
		// Sequence counts the cases of one key; PreviousID is the one before (a new fact after a decision opens the next).
		Sequence   int                    `json:"Sequence"`
		PreviousID *uuid.UUID             `json:"PreviousID"`
		OpenedAt   time.Time              `json:"OpenedAt"`
		UpdatedAt  time.Time              `json:"UpdatedAt"`
		Outcome    *int                   `json:"Outcome"`
		DecidedAt  *time.Time             `json:"DecidedAt"`
		Teams      []fairPlayTeamResponse `json:"Teams"`
		FactCount  int                    `json:"FactCount"`
		// What a row of the table says, from the first fact of the case (filled by the offset page only).
		ChallengeID   *uuid.UUID `json:"ChallengeID"`
		ChallengeName string     `json:"ChallengeName"`
		HappenedAt    time.Time  `json:"HappenedAt"`
		NoAccess      bool       `json:"NoAccess"`
		NoLab         bool       `json:"NoLab"`
		ReportKind    string     `json:"ReportKind"`
		AuthorName    string     `json:"AuthorName"`
	}

	fairPlayFactResponse struct {
		Kind        string     `json:"Kind"`
		ChallengeID *uuid.UUID `json:"ChallengeID"`
		At          time.Time  `json:"At"`
		// Payload is a derived statement of fixed shape per kind; never an address.
		Payload map[string]any `json:"Payload"`
		// Person is who sent the flag (only for readers of the attempts) or who opened the case by hand.
		Person string `json:"Person"`
	}

	// fairPlayEventResponse is a moment around the facts: "solved" (a team of the case solved a task they name) or
	// "first_open" (the subject first opened it).
	fairPlayEventResponse struct {
		Kind        string    `json:"Kind"`
		TeamID      uuid.UUID `json:"TeamID"`
		ChallengeID uuid.UUID `json:"ChallengeID"`
		At          time.Time `json:"At"`
	}

	fairPlayOpenCaseRequest struct {
		TeamID uuid.UUID `json:"TeamID"`
		// ChallengeID is the task the case is about; optional.
		ChallengeID uuid.UUID `json:"ChallengeID"`
		// Note says what happened; 1-1000 characters.
		Note string `json:"Note" binding:"max=2000"`
	}

	fairPlayCaseDetailResponse struct {
		fairPlayCaseResponse
		Reason         string     `json:"Reason"`
		DecidedBy      *uuid.UUID `json:"DecidedBy"`
		TeamMessage    string     `json:"TeamMessage"`
		TeamNotifiedAt *time.Time `json:"TeamNotifiedAt"`
		// TextsErased: the retention period is over; Reason, TeamMessage, the Reason of every decision and the Payload of
		// every fact are empty.
		TextsErased bool                    `json:"TextsErased"`
		Facts       []fairPlayFactResponse  `json:"Facts"`
		Events      []fairPlayEventResponse `json:"Events"`
		// Decisions is the history: the first decision and every revision, oldest first.
		Decisions []fairPlayDecisionResponse `json:"Decisions"`
	}

	fairPlayDecisionResponse struct {
		Kind      string     `json:"Kind"`
		Outcome   int        `json:"Outcome"`
		Reason    string     `json:"Reason"`
		DecidedBy *uuid.UUID `json:"DecidedBy"`
		DecidedAt time.Time  `json:"DecidedAt"`
	}

	fairPlayDecisionRequest struct {
		// Outcome: 0 nothing, 1 warning, 2 answer annulled, 3 team suspended, 4 team excluded, 5 person excluded.
		Outcome int16 `json:"Outcome"`
		// Reason is required for every outcome but 0; at most 1000 characters.
		Reason string `json:"Reason" binding:"max=2000"`
		// TeamID and ChallengeID name the solve to annul (outcome 2): a team of the case and one of its tasks.
		TeamID      uuid.UUID `json:"TeamID"`
		ChallengeID uuid.UUID `json:"ChallengeID"`
		// UserID is the person an exclusion (outcome 5) concerns; TeamID is their team. For outcomes 3 and 4 TeamID is the team.
		UserID uuid.UUID `json:"UserID"`
	}
)

func toFairPlayCaseResponse(v eventUseCase.FairPlayCaseView) fairPlayCaseResponse {
	teams := make([]fairPlayTeamResponse, 0, len(v.Teams))
	for _, t := range v.Teams {
		teams = append(teams, fairPlayTeamResponse{ID: t.ID, Role: t.Role, Name: t.Name})
	}
	return fairPlayCaseResponse{ID: v.ID, Rule: v.Rule, Level: v.Level, Status: v.Status, Sequence: v.Sequence, PreviousID: v.PreviousID, OpenedAt: v.OpenedAt, UpdatedAt: v.UpdatedAt,
		Outcome: v.Outcome, DecidedAt: v.DecidedAt, Teams: teams, FactCount: v.FactCount,
		ChallengeID: v.ChallengeID, ChallengeName: v.ChallengeName, HappenedAt: v.HappenedAt, NoAccess: v.NoAccess, NoLab: v.NoLab, ReportKind: v.ReportKind, AuthorName: v.AuthorName}
}

// toFairPlayDetailResponse is the page of a case. The text a team sent (payload.value) is never on it; the name of the
// person who sent a flag is shown only to who may read
// answers (answers false: the key is the data key of the route, as for the pulse).
func toFairPlayDetailResponse(v eventUseCase.FairPlayCaseDetailView, answers bool) (fairPlayCaseDetailResponse, error) {
	out := fairPlayCaseDetailResponse{fairPlayCaseResponse: toFairPlayCaseResponse(v.FairPlayCaseView), Reason: v.Reason, DecidedBy: v.DecidedBy,
		TeamMessage: v.TeamMessage, TextsErased: v.TextsErased, TeamNotifiedAt: v.TeamNotifiedAt, Facts: make([]fairPlayFactResponse, 0, len(v.Facts)),
		Decisions: make([]fairPlayDecisionResponse, 0, len(v.Decisions))}
	for _, d := range v.Decisions {
		out.Decisions = append(out.Decisions, fairPlayDecisionResponse{Kind: d.Kind, Outcome: d.Outcome, Reason: d.Reason, DecidedBy: d.DecidedBy, DecidedAt: d.DecidedAt})
	}
	for _, f := range v.Facts {
		payload := map[string]any{}
		if len(f.Payload) > 0 {
			if err := json.Unmarshal(f.Payload, &payload); err != nil {
				return out, err
			}
		}
		// The text a team sent is read in the attempts, one at a time.
		delete(payload, "value")
		person := f.Person
		if !answers && f.Kind == fairPlayCaseModel.FactForeignFlagSent {
			person = ""
		}
		out.Facts = append(out.Facts, fairPlayFactResponse{Kind: f.Kind, ChallengeID: f.ChallengeID, At: f.At, Payload: payload, Person: person})
	}
	out.Events = make([]fairPlayEventResponse, 0, len(v.Events))
	for _, e := range v.Events {
		out.Events = append(out.Events, fairPlayEventResponse{Kind: e.Kind, TeamID: e.TeamID, ChallengeID: e.ChallengeID, At: e.At})
	}
	return out, nil
}

// listFairPlayCases godoc
// @Summary The cases of fair play of an event
// @Description A case is a short list of facts about one or two teams that a rule found or a person opened; nobody is accused and nothing is applied until the jury decides. The open and the stronger first. Facts are derived statements, never an address.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param status query string false "open, decided or withdrawn; without it the withdrawn ones are left out"
// @Param rule query string false "foreign_flag, rare_wrong, report or manual"
// @Param teamId query string false "cases that concern this team"
// @Param pageSize query int false "1-200, default 200; in the offset mode the size of a page"
// @Param page query int false "offset mode: page number; the answer is then an offset page {Items, Total, Page, PageSize}, status and rule may repeat"
// @Param search query string false "offset mode: team or task name"
// @Param sortBy query string false "offset mode: teams | facts | opened; without it the open and the stronger first"
// @Param sortDir query string false "offset mode: asc | desc"
// @Success 200 {object} response.Response{data=[]fairPlayCaseResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases [get]
func (h *Handler) listFairPlayCases(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	if ctx.Query("page") != "" {
		h.listFairPlayCasesPage(ctx, eventID)
		return
	}
	f := eventUseCase.FairPlayCaseFilter{Status: ctx.Query("status"), Rule: ctx.Query("rule")}
	if f.Status != "" && f.Status != string(fairPlayCaseModel.StatusOpen) && f.Status != string(fairPlayCaseModel.StatusDecided) && f.Status != string(fairPlayCaseModel.StatusWithdrawn) {
		response.AbortWithBadRequest(ctx)
		return
	}
	switch fairPlayCaseModel.Rule(f.Rule) {
	case "", fairPlayCaseModel.RuleForeignFlag, fairPlayCaseModel.RuleRareWrong, fairPlayCaseModel.RuleReport, fairPlayCaseModel.RuleManual:
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	var err error
	if raw := ctx.Query("teamId"); raw != "" {
		if f.TeamID, err = uuid.FromString(raw); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
	}
	limit := 0
	if raw := ctx.Query("pageSize"); raw != "" {
		if limit, err = strconv.Atoi(raw); err != nil || limit < 1 || limit > eventUseCase.MaxFairPlayCasePage {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	items, err := h.useCase.ListFairPlayCases(ctx, eventID, f, limit)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]fairPlayCaseResponse, 0, len(items))
	for _, v := range items {
		out = append(out, toFairPlayCaseResponse(v))
	}
	response.AbortWithData(ctx, out)
}

func (h *Handler) listFairPlayCasesPage(ctx *gin.Context, eventID uuid.UUID) {
	q, ok := fairPlayTableQuery(ctx, map[string][]string{
		"status": {string(fairPlayCaseModel.StatusOpen), string(fairPlayCaseModel.StatusDecided), string(fairPlayCaseModel.StatusWithdrawn)},
		"rule":   {string(fairPlayCaseModel.RuleForeignFlag), string(fairPlayCaseModel.RuleRareWrong), string(fairPlayCaseModel.RuleReport), string(fairPlayCaseModel.RuleManual)},
	})
	if !ok {
		return
	}
	items, total, err := h.useCase.ListFairPlayCasesPage(ctx, eventID, q)
	if err != nil {
		tableQueryError(ctx, err)
		return
	}
	out := make([]fairPlayCaseResponse, 0, len(items))
	for _, v := range items {
		out = append(out, toFairPlayCaseResponse(v))
	}
	response.AbortWithData(ctx, pagination.NewOffsetPage(out, total, q.Page, q.PageSize))
}

// getFairPlayCase godoc
// @Summary The page of a case of fair play
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param caseId path string true "case ID"
// @Success 200 {object} response.Response{data=fairPlayCaseDetailResponse}
// @Failure 404 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases/{caseId} [get]
func (h *Handler) getFairPlayCase(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	caseID, err := uuid.FromString(ctx.Param("caseId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.GetFairPlayCase(ctx, eventID, caseID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answers, keyErr := h.readsCaseAnswers(ctx, eventID)
	if keyErr != nil {
		response.AbortWithError(ctx, keyErr)
		return
	}
	out, err := toFairPlayDetailResponse(v, answers)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, out)
}

// decideFairPlayCase godoc
// @Summary Decide a case of fair play
// @Description The jury decides: nothing (the team hears nothing), a warning, or an annulled answer (needs the team and the task). The decision and its reason are written to the event journal in the same transaction. Suspending a team, excluding it and excluding a person are applied with the decision and undone by a revision. A decided case is not decided again.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param caseId path string true "case ID"
// @Param body body fairPlayDecisionRequest true "the decision"
// @Success 200 {object} response.Response{data=fairPlayCaseDetailResponse}
// @Failure 409 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases/{caseId}/decision [post]
func (h *Handler) decideFairPlayCase(ctx *gin.Context) { h.verdictFairPlayCase(ctx, false) }

// reviseFairPlayCase godoc
// @Summary Revise the decision of a case of fair play
// @Description The jury puts a new decision over the old one of a decided case; a reason is required. The old decision stays in the history, an answer it annulled comes back, the team gets a neutral message that the decision changed. The same key as deciding.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param caseId path string true "case ID"
// @Param body body fairPlayDecisionRequest true "the new decision"
// @Success 200 {object} response.Response{data=fairPlayCaseDetailResponse}
// @Failure 409 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases/{caseId}/revision [post]
func (h *Handler) reviseFairPlayCase(ctx *gin.Context) { h.verdictFairPlayCase(ctx, true) }

func (h *Handler) verdictFairPlayCase(ctx *gin.Context, revise bool) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	caseID, err := uuid.FromString(ctx.Param("caseId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	var req fairPlayDecisionRequest
	if err = ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	in := eventUseCase.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.Outcome(req.Outcome), Reason: req.Reason, TeamID: req.TeamID, ChallengeID: req.ChallengeID, UserID: req.UserID}
	decide := h.useCase.DecideFairPlayCase
	if revise {
		decide = h.useCase.ReviseFairPlayCase
	}
	v, err := decide(ctx, eventID, caseID, in, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answers, keyErr := h.readsCaseAnswers(ctx, eventID)
	if keyErr != nil {
		response.AbortWithError(ctx, keyErr)
		return
	}
	out, err := toFairPlayDetailResponse(v, answers)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, out)
}

// openFairPlayCase godoc
// @Summary Write down a case of fair play by hand
// @Description The jury adds a case about a team of the event, and optionally one of its tasks, with a note of what happened. It is journalled; nobody is told. A team or a task of another event is refused.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body fairPlayOpenCaseRequest true "the case"
// @Success 200 {object} response.Response{data=fairPlayCaseDetailResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases [post]
func (h *Handler) openFairPlayCase(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req fairPlayOpenCaseRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	v, err := h.useCase.OpenFairPlayCase(ctx, eventID, eventUseCase.OpenFairPlayCaseInput{TeamID: req.TeamID, ChallengeID: req.ChallengeID, Note: req.Note}, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answers, keyErr := h.readsCaseAnswers(ctx, eventID)
	if keyErr != nil {
		response.AbortWithError(ctx, keyErr)
		return
	}
	out, err := toFairPlayDetailResponse(v, answers)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, out)
}

// readsCaseAnswers says whether the card of a case shows the texts of the wrong answers.
func (h *Handler) readsCaseAnswers(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	return h.holds(ctx.Request.Context(), eventID, rights.EventAnswersView)
}

// juryView: the caller decides the cases and does not work on the attempts, so the cases and reports they may read are
// the page of the jury's and no more.
func (h *Handler) juryView(ctx *gin.Context, eventID uuid.UUID) bool {
	decides, err := h.holds(ctx.Request.Context(), eventID, rights.EventVerdictsDecide)
	if err != nil || !decides {
		return false
	}
	manages, err := h.holds(ctx.Request.Context(), eventID, rights.EventAttemptsDecide)
	return err == nil && !manages
}

type fairPlayTaskResponse struct {
	ID   uuid.UUID `json:"ID"`
	Name string    `json:"Name"`
}

// fairPlayCaseTaskResponse is a task with the module it stands in.
type fairPlayCaseTaskResponse struct {
	ID         uuid.UUID `json:"ID"`
	Name       string    `json:"Name"`
	ModuleID   uuid.UUID `json:"ModuleID"`
	ModuleName string    `json:"ModuleName"`
}

// listFairPlayTasks godoc
// @Summary The names of the tasks of the event, for the page of fair play
// @Description A case names a task by its id; the page of the jury shows the name and needs no other part of the panel for it.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]fairPlayCaseTaskResponse}
// @Failure 403 {object} response.Response
// @Router /events/{id}/manage/fairplay/tasks [get]
func (h *Handler) listFairPlayTasks(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	rows, err := h.useCase.FairPlayTasks(ctx.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]fairPlayCaseTaskResponse, len(rows))
	for i, r := range rows {
		out[i] = fairPlayCaseTaskResponse{ID: r.ID, Name: r.Name, ModuleID: r.ModuleID, ModuleName: r.ModuleName}
	}
	response.AbortWithData(ctx, out)
}

// listFairPlayTeams godoc
// @Summary The teams a case can be written about
// @Description For the jury's form of a case by hand: id and name of every team of the event.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]fairPlayTaskResponse}
// @Failure 403 {object} response.Response
// @Router /events/{id}/manage/fairplay/teams [get]
func (h *Handler) listFairPlayTeams(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	rows, err := h.useCase.FairPlayTeams(ctx.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]fairPlayTaskResponse, len(rows))
	for i, r := range rows {
		out[i] = fairPlayTaskResponse{ID: r.ID, Name: r.Name}
	}
	response.AbortWithData(ctx, out)
}
