package auth

import (
	"bytes"
	"encoding/json"
	"io"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// confirmPeekBytes is how much of the body is looked at for a password: the requests are a few short fields and a
// bot-check token.
const confirmPeekBytes = 64 << 10

// confirmedBeforeCaptcha asks for the confirmation before the bot-check token is used up, so the client repeats the
// very same request after it confirmed. A request that sends a password goes on: the use case checks it.
func (h *Handler) confirmedBeforeCaptcha(ctx *gin.Context) {
	peek, err := io.ReadAll(io.LimitReader(ctx.Request.Body, confirmPeekBytes))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	ctx.Request.Body = io.NopCloser(io.MultiReader(bytes.NewReader(peek), ctx.Request.Body))
	var body struct {
		CurrentPassword string `json:"CurrentPassword"`
	}
	// A body that does not parse is refused further on, by whoever reads it whole.
	if json.Unmarshal(peek, &body) == nil && body.CurrentPassword == "" {
		// RequirePermission(rbac.PermSelf) on the route guarantees userID is present.
		claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
		if err = h.useCase.RequireConfirmation(ctx.Request.Context(), claims.UserID); err != nil {
			response.AbortWithError(ctx, err)
			return
		}
	}
	ctx.Next()
}
