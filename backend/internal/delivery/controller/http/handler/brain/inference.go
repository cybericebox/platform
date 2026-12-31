package brain

import (
	"context"
	"time"

	cbclient "github.com/cybericebox/cyber-brain-api/client"
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

type (
	inferenceUseCase interface {
		Inference(ctx context.Context) (assistantUseCase.InferenceView, error)
		SetInference(ctx context.Context, in assistantUseCase.InferenceInput, ifRevision string) (assistantUseCase.InferenceView, error)
		ResetInference(ctx context.Context, ifRevision string) (assistantUseCase.InferenceView, error)
		CheckInference(ctx context.Context, in assistantUseCase.InferenceInput) (assistantUseCase.InferenceCheck, error)
		SetInferenceRole(ctx context.Context, role string, in assistantUseCase.RoleInput, ifRevision string) (assistantUseCase.InferenceView, error)
		RemoveInferenceRole(ctx context.Context, role, ifRevision string) (assistantUseCase.InferenceView, error)
		CheckInferenceRole(ctx context.Context, role string, in assistantUseCase.RoleInput) (assistantUseCase.InferenceCheck, error)
	}

	inferenceResponse struct {
		// Supported is false when the connected cyber-brain has no such setting.
		Supported  bool              `json:"Supported"`
		Changeable bool              `json:"Changeable"`
		KeySet     bool              `json:"KeySet"`
		Source     string            `json:"Source" enums:"none,default,custom"`
		Protocol   string            `json:"Protocol" enums:"openai,anthropic"`
		BaseURL    string            `json:"BaseURL"`
		Model      string            `json:"Model"`
		Preset     string            `json:"Preset"`
		Revision   string            `json:"Revision"`
		RoleModels map[string]string `json:"RoleModels"`
		// RoleServers are the roles with a server of their own.
		RoleServers map[string]roleServerResponse `json:"RoleServers"`
		Roles       []string                      `json:"Roles"`
		// RoleList and RoleGroups describe the roles in the order to show them.
		RoleList   []roleDescriptionResponse `json:"RoleList"`
		RoleGroups []roleGroupResponse       `json:"RoleGroups"`
		UpdatedAt  *time.Time                `json:"UpdatedAt"`
	}

	// roleDescriptionResponse: Title and About are by language code. StandIn is what does the work while the role has
	// no model (StandInRole names the role when it is another one).
	roleDescriptionResponse struct {
		Key           string            `json:"Key"`
		Group         string            `json:"Group"`
		Title         map[string]string `json:"Title"`
		About         map[string]string `json:"About"`
		StandIn       string            `json:"StandIn" enums:"main_model,other_role,left_out"`
		StandInRole   string            `json:"StandInRole"`
		NeedsPictures bool              `json:"NeedsPictures"`
		NotInUse      bool              `json:"NotInUse"`
	}

	roleGroupResponse struct {
		Key   string            `json:"Key"`
		Title map[string]string `json:"Title"`
	}

	roleServerResponse struct {
		Protocol string `json:"Protocol" enums:"openai,anthropic"`
		BaseURL  string `json:"BaseURL"`
		Model    string `json:"Model"`
		KeySet   bool   `json:"KeySet"`
	}

	// roleRequest is one role as it is to be. Without Protocol and BaseURL the model is asked of the server of the
	// setting. AccessKey is write-only: absent keeps the key of the role, "" at the server of the setting uses its key.
	roleRequest struct {
		Protocol  string              `json:"Protocol"`
		BaseURL   string              `json:"BaseURL"`
		AccessKey *cbclient.AccessKey `json:"AccessKey" swaggertype:"string"`
		Model     string              `json:"Model"`
		// Revision is the one the change was made on.
		Revision string `json:"Revision"`
	}

	// inferenceRequest changes only what is present. AccessKey is write-only: no answer carries it, and a new address or
	// protocol needs it again.
	inferenceRequest struct {
		Protocol   *string             `json:"Protocol"`
		BaseURL    *string             `json:"BaseURL"`
		AccessKey  *cbclient.AccessKey `json:"AccessKey" swaggertype:"string"`
		Model      *string             `json:"Model"`
		RoleModels map[string]string   `json:"RoleModels"`
		Preset     *string             `json:"Preset"`
		// Revision is the one the change was made on.
		Revision string `json:"Revision"`
	}

	modelCheckResponse struct {
		Model string `json:"Model"`
		// Problem: "" (the model answered), unreachable, certificate, key_refused, model_unknown, limit, not_understood,
		// server_failed, no_pictures (the role needs a model that takes pictures) or failed.
		Problem string `json:"Problem"`
		// Role names the role the model was tried for, "" for no single one.
		Role string `json:"Role"`
	}

	inferenceCheckResponse struct {
		Checks  []modelCheckResponse `json:"Checks"`
		Offered []string             `json:"Offered"`
	}
)

func (r inferenceRequest) input() assistantUseCase.InferenceInput {
	return assistantUseCase.InferenceInput{Protocol: r.Protocol, BaseURL: r.BaseURL, AccessKey: r.AccessKey, Model: r.Model, RoleModels: r.RoleModels, Preset: r.Preset}
}

// journal records which fields were changed, never a value.
func journal(ctx *gin.Context, fields []string) {
	audit.SetTarget(ctx, "brain")
	changes := make([]adminAuditUseCase.Change, 0, len(fields))
	for _, field := range fields {
		changes = append(changes, adminAuditUseCase.Change{Field: field, Redacted: true})
	}
	audit.SetChanges(ctx, changes)
}

func (h *Handler) inferenceAnswer(ctx *gin.Context, v assistantUseCase.InferenceView, err error) {
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	servers := make(map[string]roleServerResponse, len(v.RoleServers))
	for role, server := range v.RoleServers {
		servers[role] = roleServerResponse(server)
	}
	roles := make([]roleDescriptionResponse, 0, len(v.RoleList))
	for _, role := range v.RoleList {
		roles = append(roles, roleDescriptionResponse{Key: role.Key, Group: role.Group, Title: role.Title, About: role.About,
			StandIn: role.StandIn, StandInRole: role.StandInRoleKey, NeedsPictures: role.NeedsPictures, NotInUse: role.NotInUse})
	}
	groups := make([]roleGroupResponse, 0, len(v.RoleGroups))
	for _, group := range v.RoleGroups {
		groups = append(groups, roleGroupResponse(group))
	}
	response.AbortWithData(ctx, inferenceResponse{Supported: v.Supported, Changeable: v.Changeable, KeySet: v.KeySet, Source: v.Source,
		Protocol: v.Protocol, BaseURL: v.BaseURL, Model: v.Model, Preset: v.Preset, Revision: v.Revision, RoleModels: v.RoleModels,
		RoleServers: servers, Roles: v.Roles, RoleList: roles, RoleGroups: groups, UpdatedAt: v.UpdatedAt})
}

// GetBrainInference godoc
// @Summary  Where the models of cyber-brain come from; never the access key
// @Tags     brain
// @Produce  json
// @Success  200  {object}  response.Response{data=inferenceResponse}
// @Router   /brain/inference [get]
func (h *Handler) getInference(ctx *gin.Context) {
	v, err := h.useCase.Inference(ctx)
	h.inferenceAnswer(ctx, v, err)
}

// SetBrainInference godoc
// @Summary  Set the source of the models; absent fields stay as they are
// @Tags     brain
// @Accept   json
// @Produce  json
// @Param    body  body      inferenceRequest  true  "change and the revision it was made on"
// @Success  200   {object}  response.Response{data=inferenceResponse}
// @Failure  400   {object}  response.Response  "refused (Context.field, Context.reason)"
// @Failure  409   {object}  response.Response  "changed by somebody else, or not supported"
// @Router   /brain/inference [put]
func (h *Handler) setInference(ctx *gin.Context) {
	var req inferenceRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, errInferenceBody)
		return
	}
	journal(ctx, req.input().Fields())
	v, err := h.useCase.SetInference(ctx, req.input(), req.Revision)
	h.inferenceAnswer(ctx, v, err)
}

// ResetBrainInference godoc
// @Summary  Go back to the default source of the models; the stored key is removed
// @Tags     brain
// @Produce  json
// @Param    revision  query     string  false  "the revision the page shows"
// @Success  200       {object}  response.Response{data=inferenceResponse}
// @Failure  409       {object}  response.Response  "changed by somebody else, or not supported"
// @Router   /brain/inference [delete]
func (h *Handler) resetInference(ctx *gin.Context) {
	audit.SetTarget(ctx, "brain")
	v, err := h.useCase.ResetInference(ctx, ctx.Query("revision"))
	h.inferenceAnswer(ctx, v, err)
}

// CheckBrainInference godoc
// @Summary  Try a change out without keeping it; may take a minute
// @Tags     brain
// @Accept   json
// @Produce  json
// @Param    body  body      inferenceRequest  true  "change to try; empty tries what works now"
// @Success  200   {object}  response.Response{data=inferenceCheckResponse}
// @Failure  400   {object}  response.Response  "refused (Context.field, Context.reason)"
// @Router   /brain/inference/check [post]
func (h *Handler) checkInference(ctx *gin.Context) {
	var req inferenceRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, errInferenceBody)
		return
	}
	audit.SetTarget(ctx, "brain")
	v, err := h.useCase.CheckInference(ctx, req.input())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answerCheck(ctx, v)
}

func answerCheck(ctx *gin.Context, v assistantUseCase.InferenceCheck) {
	out := inferenceCheckResponse{Checks: make([]modelCheckResponse, 0, len(v.Checks)), Offered: v.Offered}
	for _, check := range v.Checks {
		out.Checks = append(out.Checks, modelCheckResponse(check))
	}
	response.AbortWithData(ctx, out)
}
