package event

import (
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type runPulseTeamsResponse struct {
	// Active are the counted teams with a sign of life in the last 30 minutes.
	Active int `json:"Active"`
	Total  int `json:"Total"`
}

type runPulseFailedStandResponse struct {
	TeamID        uuid.UUID `json:"TeamID"`
	TeamName      string    `json:"TeamName"`
	ChallengeID   uuid.UUID `json:"ChallengeID"`
	ChallengeName string    `json:"ChallengeName"`
	// ReasonCode: image_unavailable | status_unavailable | topology_unavailable | bootstrap_failed | deploy_failed | lab_failed.
	ReasonCode string `json:"ReasonCode"`
	// Device is what the reason names (the image of image_unavailable); empty otherwise.
	Device string `json:"Device"`
}

type runPulseWrongAnswerResponse struct {
	ChallengeID uuid.UUID `json:"ChallengeID"`
	Name        string    `json:"Name"`
	Answer      string    `json:"Answer"`
	Teams       int64     `json:"Teams"`
	Attempts    int64     `json:"Attempts"`
}

type runPulseStuckResponse struct {
	TeamID              uuid.UUID  `json:"TeamID"`
	Name                string     `json:"Name"`
	WrongAttempts       int64      `json:"WrongAttempts"`
	MinutesWithoutSolve int64      `json:"MinutesWithoutSolve"`
	LastActivityAt      *time.Time `json:"LastActivityAt" extensions:"x-nullable"`
}

type runPulseUnopenedResponse struct {
	ChallengeID      uuid.UUID `json:"ChallengeID"`
	Name             string    `json:"Name"`
	OpenedForMinutes int64     `json:"OpenedForMinutes"`
}

type runPulseWaitingFormResponse struct {
	FormID uuid.UUID `json:"FormID"`
	Title  string    `json:"Title"`
	Count  int       `json:"Count"`
	Since  time.Time `json:"Since"`
}

type runPulseWaitingChecksResponse struct {
	// Count: the answers to forms that wait for an organiser (a team counts once); OldestSince: since when the oldest waits.
	Count       int        `json:"Count"`
	OldestSince *time.Time `json:"OldestSince" extensions:"x-nullable"`
	// Forms: the forms they wait in, the most waiting first, then the longest waiting.
	Forms []runPulseWaitingFormResponse `json:"Forms"`
}

type runPulseResponse struct {
	AsOf        time.Time             `json:"AsOf"`
	Teams       runPulseTeamsResponse `json:"Teams"`
	Solves      int64                 `json:"Solves"`
	LastSolveAt *time.Time            `json:"LastSolveAt" extensions:"x-nullable"`
	// FailedStands are the first rows (at most 20); FailedStandsTotal counts all of them.
	FailedStands      []runPulseFailedStandResponse `json:"FailedStands"`
	FailedStandsTotal int                           `json:"FailedStandsTotal"`
	// StandsAllowed: the caller may read the stands; without it FailedStands is empty and only the count stays.
	StandsAllowed bool `json:"StandsAllowed"`
	// AnswersAllowed: the caller may see answer texts; without it SameWrongAnswers is empty.
	AnswersAllowed bool `json:"AnswersAllowed"`
	// SameWrongAnswers: the same wrong answer from at least 3 teams to one task (at most 5 rows).
	SameWrongAnswers []runPulseWrongAnswerResponse `json:"SameWrongAnswers"`
	// Stuck: teams without a solve for 30 minutes that are quiet or keep failing (at most 10 rows); StuckTotal counts all.
	Stuck      []runPulseStuckResponse `json:"Stuck"`
	StuckTotal int                     `json:"StuckTotal"`
	// Unopened: published tasks open for 30 minutes or more that no team has opened.
	Unopened []runPulseUnopenedResponse `json:"Unopened"`
	// WaitingChecks: the answers of forms that wait for a decision of an organiser (accept, return, waive). Absent for a caller who
	// may not decide on forms.
	WaitingChecks *runPulseWaitingChecksResponse `json:"WaitingChecks,omitempty"`
}

// toRunPulseResponse: answers is the right to read answers (the texts of the same wrong answer); stands is the right to read the stands (the
// teams, tasks and images of the failed machines): without it only the count of failed stands stays; decides is the right to decide on
// forms (the answers that wait are shown to that person only).
func toRunPulseResponse(v eventAnalyticsUseCase.RunPulseView, answers, stands, decides bool) runPulseResponse {
	out := runPulseResponse{
		AsOf: v.AsOf, Teams: runPulseTeamsResponse{Active: v.Teams.Active, Total: v.Teams.Total}, Solves: v.Solves, LastSolveAt: v.LastSolveAt,
		FailedStands: make([]runPulseFailedStandResponse, 0, len(v.FailedStands)), FailedStandsTotal: v.FailedStandsTotal, AnswersAllowed: answers, StandsAllowed: stands,
		SameWrongAnswers: []runPulseWrongAnswerResponse{}, Stuck: make([]runPulseStuckResponse, 0, len(v.Stuck)), StuckTotal: v.StuckTotal,
		Unopened: make([]runPulseUnopenedResponse, 0, len(v.Unopened)),
	}
	if decides {
		forms := make([]runPulseWaitingFormResponse, 0, len(v.WaitingChecks.Forms))
		for _, form := range v.WaitingChecks.Forms {
			forms = append(forms, runPulseWaitingFormResponse{FormID: form.FormID, Title: form.Title, Count: form.Count, Since: form.Since})
		}
		out.WaitingChecks = &runPulseWaitingChecksResponse{Count: v.WaitingChecks.Count, OldestSince: v.WaitingChecks.OldestSince, Forms: forms}
	}
	for _, s := range v.FailedStands {
		if !stands {
			break
		}
		out.FailedStands = append(out.FailedStands, runPulseFailedStandResponse{TeamID: s.TeamID, TeamName: s.TeamName, ChallengeID: s.ChallengeID, ChallengeName: s.ChallengeName, ReasonCode: s.ReasonCode, Device: s.Device})
	}
	if answers {
		for _, a := range v.SameWrongAnswers {
			out.SameWrongAnswers = append(out.SameWrongAnswers, runPulseWrongAnswerResponse{ChallengeID: a.ChallengeID, Name: a.Name, Answer: a.Answer, Teams: a.Teams, Attempts: a.Attempts})
		}
	}
	for _, s := range v.Stuck {
		out.Stuck = append(out.Stuck, runPulseStuckResponse{TeamID: s.TeamID, Name: s.Name, WrongAttempts: s.WrongAttempts, MinutesWithoutSolve: s.MinutesWithoutSolve, LastActivityAt: s.LastActivityAt})
	}
	for _, u := range v.Unopened {
		out.Unopened = append(out.Unopened, runPulseUnopenedResponse{ChallengeID: u.ChallengeID, Name: u.Name, OpenedForMinutes: u.OpenedForMinutes})
	}
	return out
}

// mayDecideOnForms: the right to decide on the answers to forms, by the check of the accept, return and waive routes (whatever the
// authorization mode, the same one). A refusal is a plain "no"; any other failure is the caller's error.
func (h *Handler) mayDecideOnForms(ctx *gin.Context, eventID, userID uuid.UUID) (bool, error) {
	err := h.requireRight(ctx, eventID, userID, rights.EventFormsReview)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()) {
		return false, nil
	}
	return false, err
}

// getRunPulse godoc
// @Summary What is happening in the running event, in one read
// @Description Teams active and total, solves, failed machines, the same wrong answer from several teams (answer texts only with the right to read answers), stuck teams and tasks nobody opened, and the forms with answers that wait for a decision (WaitingChecks, only for a caller who may decide on forms). Computed once per event and shared by every organiser (10 seconds).
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=runPulseResponse}
// @Router /events/{id}/manage/run/pulse [get]
func (h *Handler) getRunPulse(ctx *gin.Context) {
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
	standsErr := h.requireRight(ctx, eventID, claims.UserID, rights.EventLabsView)
	if standsErr != nil && !errors.Is(standsErr, eventManagerModel.ErrEventManagementForbidden.Err()) {
		response.AbortWithError(ctx, standsErr)
		return
	}
	v, err2 := h.useCase.GetRunPulse(ctx, eventID)
	if err2 != nil {
		response.AbortWithError(ctx, err2)
		return
	}
	// The answers that wait are for the one who may decide on them: the check the accept, return and waive routes make.
	decides, decideErr := h.mayDecideOnForms(ctx, eventID, claims.UserID)
	if decideErr != nil {
		response.AbortWithError(ctx, decideErr)
		return
	}
	response.AbortWithData(ctx, toRunPulseResponse(v, err == nil, standsErr == nil, decides))
}
