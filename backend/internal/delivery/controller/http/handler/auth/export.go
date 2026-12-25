package auth

import (
	"encoding/json"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// exportMyData godoc
// @Summary  Download everything the platform stores about the current user (JSON file)
// @Description  Needs a confirmation of this session (POST /auth/step-up) in the last 5 minutes, made with a passkey or the authenticator app when the account has one (401 STEP_UP_REQUIRED, 53801, otherwise). It is a plain link, so a client asks GET /auth/second-factor (StepUpMethod, StepUpExpiresAt) before it navigates. It is limited to 5 downloads per 10 minutes (429 with RetryAfterSeconds). The answer is the file itself, not the usual envelope.
// @Tags     auth
// @Produce  json
// @Success  200  {object}  userModel.DataExport
// @Failure  401  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /auth/account/export [get]
func (h *Handler) exportMyData(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	data, err := h.useCase.ExportMyData(ctx.Request.Context(), claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	body, err := json.MarshalIndent(
		data,
		"",
		"  ",
	) //nolint:musttag // the file format is the PascalCase field names of DataExport
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header(
		"Content-Disposition",
		`attachment; filename="cyber-ice-box-my-data-`+data.ExportedAt.Format(
			"2006-01-02",
		)+`.json"`,
	)
	ctx.Header("Cache-Control", "no-store")
	ctx.Header("X-Content-Type-Options", "nosniff")
	ctx.Data(http.StatusOK, "application/json; charset=utf-8", body)
	ctx.Abort()
}
