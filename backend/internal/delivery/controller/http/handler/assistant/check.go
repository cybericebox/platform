package assistant

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	cbrun "github.com/cybericebox/cyber-brain-api/run"
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const maxCheckBody = 64 << 10

type (
	// ICheckUseCase is the port of the check of a module by solving it. Every call authorizes the actor to edit the module.
	ICheckUseCase interface {
		StartCheck(ctx context.Context, actor exerciseUseCase.Actor, in assistantUseCase.CheckInput) (assistantUseCase.CheckView, error)
		Check(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (assistantUseCase.CheckView, error)
		StopCheck(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (assistantUseCase.CheckView, error)
	}

	CheckHandler struct {
		useCase ICheckUseCase
		prot    IProtection
	}

	startCheckRequest struct {
		VersionID uuid.UUID `json:"VersionID"`
		VariantID uuid.UUID `json:"VariantID"`
		// SessionID is the chat to tell how it went; it must have made the module.
		SessionID string `json:"SessionID"`
		// Tasks are names of tasks; empty means all of them.
		Tasks []string `json:"Tasks"`
	}

	checkStepResponse struct {
		Number  int    `json:"Number"`
		Label   string `json:"Label"`
		Preview string `json:"Preview,omitempty"`
	}

	checkTaskResponse struct {
		TaskID string `json:"TaskID"`
		Name   string `json:"Name"`
		// State is pending, running or done.
		State string `json:"State"`
		// Outcome is solved, unsolved, locked or unchecked; Reason is web, network, time, tries, judge, service, stopped, lab or limit.
		Outcome string  `json:"Outcome,omitempty"`
		Reason  string  `json:"Reason,omitempty"`
		Seconds int64   `json:"Seconds,omitempty"`
		Tokens  int64   `json:"Tokens,omitempty"`
		Cost    float64 `json:"Cost,omitempty"`
		// ExpectedMinutes is an estimate of how long a person needs.
		ExpectedMinutes int                 `json:"ExpectedMinutes,omitempty"`
		Steps           []checkStepResponse `json:"Steps,omitempty"`
	}

	checkResponse struct {
		ID string `json:"ID"`
		// State is starting, running, closing, finished, failed or stopped.
		State         string `json:"State"`
		FailureReason string `json:"FailureReason,omitempty"`
		VersionID     string `json:"VersionID"`
		VariantID     string `json:"VariantID"`
		// SessionID is the chat it was started from.
		SessionID  string              `json:"SessionID,omitempty"`
		CreatedAt  time.Time           `json:"CreatedAt"`
		FinishedAt *time.Time          `json:"FinishedAt,omitempty"`
		Tokens     int64               `json:"Tokens,omitempty"`
		Cost       float64             `json:"Cost,omitempty"`
		Tasks      []checkTaskResponse `json:"Tasks"`
	}

	checkViewResponse struct {
		// Available: a check can be started here by the reader.
		Available bool `json:"Available"`
		// Changed: the module is not what was checked any more.
		Changed bool           `json:"Changed"`
		Check   *checkResponse `json:"Check"`
	}
)

func NewCheck(useCase ICheckUseCase, prot IProtection) *CheckHandler {
	return &CheckHandler{useCase: useCase, prot: prot}
}

func (h *CheckHandler) Init(r *gin.RouterGroup) {
	g := r.Group("exercises/:id/solve-check")
	self := h.prot.RequirePermission(rbac.PermSelf)
	edits := authz.AnyOf(authz.SourceObject("exercise"), authz.ExercisesUpdate, authz.EventExercisesUpdate).Or(authz.RelAuthor)
	g.GET("", h.prot.Route(edits.And(authz.CyberbrainRunsRead), self), h.get)
	g.POST("", h.prot.Route(edits.And(authz.CyberbrainRunsStart), self), h.start)
	g.POST("stop", h.prot.Route(edits.And(authz.CyberbrainRunsStart), self), h.stop)
}

func checkToResponse(view assistantUseCase.CheckView) checkViewResponse {
	out := checkViewResponse{Available: view.Available, Changed: view.Changed}
	if view.Run == nil {
		return out
	}
	run := view.Run
	check := checkResponse{
		ID: run.ID.String(), State: string(run.State), FailureReason: run.FailureReason, VersionID: run.VersionID.String(), VariantID: run.VariantID.String(),
		SessionID: run.SessionID, CreatedAt: run.CreatedAt, FinishedAt: timePtr(run.FinishedAt), Tasks: make([]checkTaskResponse, 0, len(view.Tasks)),
	}
	for _, t := range view.Tasks {
		task := checkTaskResponse{
			TaskID: t.TaskID.String(), Name: t.Name, State: string(t.State), Outcome: string(t.Outcome), Reason: t.Reason,
			Tokens: t.Tokens, Cost: t.Cost, ExpectedMinutes: t.ExpectedMinutes,
		}
		if !t.StartedAt.IsZero() && t.FinishedAt.After(t.StartedAt) {
			task.Seconds = int64(t.FinishedAt.Sub(t.StartedAt) / time.Second)
		}
		var report cbrun.Report
		if len(t.Report) > 0 && json.Unmarshal(t.Report, &report) == nil {
			for _, s := range report.Steps {
				task.Steps = append(task.Steps, checkStepResponse{Number: s.Number, Label: s.Label, Preview: s.Preview})
			}
		}
		check.Tokens, check.Cost = check.Tokens+t.Tokens, check.Cost+t.Cost
		check.Tasks = append(check.Tasks, task)
	}
	out.Check = &check
	return out
}

func (h *CheckHandler) module(c *gin.Context) (actor exerciseUseCase.Actor, exerciseID uuid.UUID, ok bool) {
	claims, found := rbac.CurrentUserSessionFromContext(c.Request.Context())
	if !found {
		response.AbortWithUnauthenticated(c)
		return actor, exerciseID, false
	}
	exerciseID, err := uuid.FromString(c.Param("id"))
	if err != nil {
		response.AbortWithBadRequest(c)
		return actor, exerciseID, false
	}
	return exerciseUseCase.Actor{UserID: claims.UserID}, exerciseID, true
}

// get godoc
// @Summary  The last check of a module by solving it
// @Tags     exercises
// @Produce  json
// @Success  200  {object}  response.Response{data=checkViewResponse}
// @Router   /exercises/{id}/solve-check [get]
func (h *CheckHandler) get(c *gin.Context) {
	h.answer(c, http.StatusOK, h.useCase.Check)
}

// stop godoc
// @Summary  Stop the check of a module; its stand is removed
// @Tags     exercises
// @Produce  json
// @Success  200  {object}  response.Response{data=checkViewResponse}
// @Router   /exercises/{id}/solve-check/stop [post]
func (h *CheckHandler) stop(c *gin.Context) {
	h.answer(c, http.StatusOK, h.useCase.StopCheck)
}

// start godoc
// @Summary  Check a module by having Cyber Brain solve its tasks as a participant
// @Tags     exercises
// @Accept   json
// @Produce  json
// @Param    body  body      startCheckRequest  true  "What to check"
// @Success  202   {object}  response.Response{data=checkViewResponse}
// @Router   /exercises/{id}/solve-check [post]
func (h *CheckHandler) start(c *gin.Context) {
	h.answer(c, http.StatusAccepted, func(ctx context.Context, actor exerciseUseCase.Actor, exerciseID uuid.UUID) (assistantUseCase.CheckView, error) {
		var in startCheckRequest
		if err := json.NewDecoder(io.LimitReader(c.Request.Body, maxCheckBody)).Decode(&in); err != nil ||
			in.SessionID != "" && !sessionIDPattern.MatchString(in.SessionID) || len(in.Tasks) > assistantModel.SolveCheckTasks {
			return assistantUseCase.CheckView{}, assistantModel.ErrAssistantRejected.Err()
		}
		return h.useCase.StartCheck(ctx, actor, assistantUseCase.CheckInput{
			ExerciseID: exerciseID, VersionID: in.VersionID, VariantID: in.VariantID, Session: in.SessionID, Tasks: in.Tasks,
		})
	})
}

func (h *CheckHandler) answer(c *gin.Context, status int, call func(context.Context, exerciseUseCase.Actor, uuid.UUID) (assistantUseCase.CheckView, error)) {
	actor, exerciseID, ok := h.module(c)
	if !ok {
		return
	}
	view, err := call(c.Request.Context(), actor, exerciseID)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithDataStatus(c, status, checkToResponse(view))
}
