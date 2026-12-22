package event

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// fairPlayUseCase is the cases of fair play: read by organisers with the sensitive analytics, decided by the jury.
type fairPlayUseCase interface {
	ListFairPlayCases(ctx context.Context, eventID uuid.UUID, f eventUseCase.FairPlayCaseFilter, limit int) ([]eventUseCase.FairPlayCaseView, error)
	GetFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	DecideFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	ReviseFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error)
	FairPlayTimeline(ctx context.Context, eventID, teamA, teamB uuid.UUID, juryView bool) ([]eventUseCase.FairPlayTimelineRow, error)
	FairPlayTasks(ctx context.Context, eventID uuid.UUID) ([]eventUseCase.FairPlayTaskView, error)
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
	}

	fairPlayFactResponse struct {
		Kind        string     `json:"Kind"`
		ChallengeID *uuid.UUID `json:"ChallengeID"`
		At          time.Time  `json:"At"`
		// Payload is a derived statement of fixed shape per kind; never an address.
		Payload map[string]any `json:"Payload"`
	}

	fairPlayCaseDetailResponse struct {
		fairPlayCaseResponse
		Reason         string     `json:"Reason"`
		DecidedBy      *uuid.UUID `json:"DecidedBy"`
		TeamMessage    string     `json:"TeamMessage"`
		TeamNotifiedAt *time.Time `json:"TeamNotifiedAt"`
		// TextsErased: the retention period is over; Reason, TeamMessage, the Reason of every decision and the Payload of
		// every fact are empty.
		TextsErased bool                   `json:"TextsErased"`
		Facts       []fairPlayFactResponse `json:"Facts"`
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

	fairPlayTimelineResponse struct {
		Rows []eventUseCase.FairPlayTimelineRow `json:"Rows"`
	}
)

func toFairPlayCaseResponse(v eventUseCase.FairPlayCaseView) fairPlayCaseResponse {
	teams := make([]fairPlayTeamResponse, 0, len(v.Teams))
	for _, t := range v.Teams {
		teams = append(teams, fairPlayTeamResponse{ID: t.ID, Role: t.Role, Name: t.Name})
	}
	return fairPlayCaseResponse{ID: v.ID, Rule: v.Rule, Level: v.Level, Status: v.Status, Sequence: v.Sequence, PreviousID: v.PreviousID, OpenedAt: v.OpenedAt, UpdatedAt: v.UpdatedAt,
		Outcome: v.Outcome, DecidedAt: v.DecidedAt, Teams: teams, FactCount: v.FactCount}
}

// toFairPlayDetailResponse is the page of a case. The text of a wrong answer a team sent (payload.value) is shown only to who may read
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
		if !answers {
			delete(payload, "value")
		}
		out.Facts = append(out.Facts, fairPlayFactResponse{Kind: f.Kind, ChallengeID: f.ChallengeID, At: f.At, Payload: payload})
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
// @Param pageSize query int false "1-200, default 200"
// @Success 200 {object} response.Response{data=[]fairPlayCaseResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/fairplay/cases [get]
func (h *Handler) listFairPlayCases(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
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

// fairPlayTimeline godoc
// @Summary Two teams side by side, task by task
// @Description For the page of a case and for any two teams of the event a person chose: the time each solved a task, the wrong answers sent and the difference. Computed when asked; nothing is kept.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param teamA query string true "team ID"
// @Param teamB query string true "team ID"
// @Success 200 {object} response.Response{data=fairPlayTimelineResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/fairplay/timeline [get]
func (h *Handler) fairPlayTimeline(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	a, errA := uuid.FromString(ctx.Query("teamA"))
	b, errB := uuid.FromString(ctx.Query("teamB"))
	if errA != nil || errB != nil || a == b {
		response.AbortWithBadRequest(ctx)
		return
	}
	rows, err := h.useCase.FairPlayTimeline(ctx, eventID, a, b, h.juryView(ctx, eventID))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, fairPlayTimelineResponse{Rows: rows})
}

// requireFairPlayRead admits who reads the cases: today the owner, write moderators and platform admins (the sensitive
// analytics gate); under AUTHZ_MODE keys, event.stats.sensitive.read, which the jury holds.
func (h *Handler) requireFairPlayRead(ctx *gin.Context) {
	h.requireEventKeyOrJury(ctx, "event.stats.sensitive.read", authz.EventStatsSensitiveRead)
}

// holdsJuryRole: in the gate and compare modes, whether the caller holds the jury role at the event (event.verdicts.decide,
// to a person or through a group). A juror who is not an organiser gets through the gate of exactly the routes the page of
// the jury uses (the entry, the cases and reports, the tasks' names, the decision) and no other: today's gate knows only the
// members of event_managers. In the keys mode the key check already decides, so nothing is added.
func (h *Handler) holdsJuryRole(ctx *gin.Context, eventID uuid.UUID) bool {
	if authz.ModeOf(ctx.Request.Context()) == authz.ModeKeys {
		return false
	}
	_, holds, err := h.useCase.VerdictHolder(ctx.Request.Context(), eventID)
	return err == nil && holds
}

// readsCaseAnswers says whether the card of a case shows the texts of the wrong answers: who holds
// event.attempts.answers.read at the event. In the gate and compare modes today's gate knows organisers only, so the
// jury role, which holds that key, is asked for too.
func (h *Handler) readsCaseAnswers(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	allowed, err := h.holdsEventKey(ctx, eventID, "event.attempts.answers.read", authz.EventAttemptsAnswersRead)
	if err != nil || allowed {
		return allowed, err
	}
	return h.holdsJuryRole(ctx, eventID), nil
}

// juryView: the caller is a juror who is no organiser, so the cases and reports they may read are the page of the jury's and no
// more: in the gate and compare modes the gate does not let them in as an organiser (they came through the jury role), in the keys mode
// they hold the jury key and no key to write the attempts, which every role that manages the event holds (reading does not widen it).
func (h *Handler) juryView(ctx *gin.Context, eventID uuid.UUID) bool {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return false
	}
	jury, err := authz.Decide(ctx.Request.Context(), "event.fairplay.jury-view",
		func() (bool, error) {
			manages, err := h.gateManages(ctx, eventID, claims)
			if err != nil || manages {
				return false, err
			}
			// Reading the event (an observer, an analyst) does not widen the view: nobody sees more by two roles than by the wider one.
			return h.holdsJuryRole(ctx, eventID), nil
		},
		func(k authz.Holds) (bool, error) {
			manages, err := k.Event(authz.EventAttemptsUpdate, eventID)
			if err != nil || manages {
				return false, err
			}
			return k.Event(authz.EventVerdictsDecide, eventID)
		})
	return err == nil && jury
}

// requireEventKeyOrJury is requireEventKey that also admits a holder of the jury role (holdsJuryRole).
func (h *Handler) requireEventKeyOrJury(ctx *gin.Context, name string, key authz.Key) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	allowed, err := h.holdsEventKey(ctx, eventID, name, key)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !allowed && !h.holdsJuryRole(ctx, eventID) {
		response.AbortWithError(ctx, eventManagerForbidden())
	}
}

type fairPlayTaskResponse struct {
	ID   uuid.UUID `json:"ID"`
	Name string    `json:"Name"`
}

// listFairPlayTasks godoc
// @Summary The names of the tasks of the event, for the page of fair play
// @Description A case names a task by its id; the page of the jury shows the name and needs no other part of the panel for it.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]fairPlayTaskResponse}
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
	out := make([]fairPlayTaskResponse, len(rows))
	for i, r := range rows {
		out[i] = fairPlayTaskResponse{ID: r.ID, Name: r.Name}
	}
	response.AbortWithData(ctx, out)
}

// requireVerdict admits who decides (authz.VerdictAdmits): under AUTHZ_MODE keys only the holders of event.verdicts.decide
// (the jury; the owner does not hold it by default); in the gate mode, while the event has no jury, today's gate (the owner,
// write moderators and platform admins as for every manage write), and as soon as the event has a jury only its holders.
func (h *Handler) requireVerdict(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithError(ctx, eventManagerModel.ErrEventManagementForbidden.Err())
		return
	}
	allowed, err := h.verdictAllowed(ctx, eventID, claims)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !allowed {
		response.AbortWithError(ctx, eventManagerForbidden())
	}
}

// verdictAllowed is authz.VerdictAdmits for the caller of the request: the same rule for a decision and for the answer to an appeal.
func (h *Handler) verdictAllowed(ctx *gin.Context, eventID uuid.UUID, claims rbac.Claims) (bool, error) {
	jury, holds, err := h.useCase.VerdictHolder(ctx.Request.Context(), eventID)
	if err != nil {
		return false, err
	}
	mode := authz.ModeOf(ctx.Request.Context())
	gateAllowed := false
	allowed, err := authz.VerdictAdmits(mode, jury, holds, func() (bool, error) {
		var gateErr error
		gateAllowed, gateErr = h.gateManages(ctx, eventID, claims)
		return gateAllowed, gateErr
	})
	if err != nil {
		return false, err
	}
	if mode == authz.ModeCompare && !jury && gateAllowed != holds {
		authz.Disagree(ctx.Request.Context(), "event.requireVerdict", gateAllowed, holds)
	}
	return allowed, nil
}

func (h *Handler) requireEventKey(ctx *gin.Context, name string, key authz.Key) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	allowed, err := h.holdsEventKey(ctx, eventID, name, key)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !allowed {
		response.AbortWithError(ctx, eventManagerForbidden())
	}
}

// holdsEventKey says whether the caller holds the key at the event: under AUTHZ_MODE keys the key decides, otherwise today's gate (a
// platform write permission or a manager of the event).
func (h *Handler) holdsEventKey(ctx *gin.Context, eventID uuid.UUID, name string, key authz.Key) (bool, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return false, eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return authz.Decide(ctx.Request.Context(), name, func() (bool, error) { return h.gateManages(ctx, eventID, claims) },
		func(k authz.Holds) (bool, error) { return k.Event(key, eventID) })
}

// gateManages is today's gate of an organiser's write: the platform write permission or a manager of the event.
func (h *Handler) gateManages(ctx *gin.Context, eventID uuid.UUID, claims rbac.Claims) (bool, error) {
	if claims.Role.HasPermission(rbac.PermEventsWrite) {
		return true, nil
	}
	manageErr := h.useCase.RequireManageEvent(ctx, eventID, claims.UserID)
	if manageErr != nil && !errors.Is(manageErr, eventManagerModel.ErrEventManagementForbidden.Err()) {
		return false, manageErr
	}
	return manageErr == nil, nil
}

func eventManagerForbidden() error { return eventManagerModel.ErrEventManagementForbidden.Err() }
