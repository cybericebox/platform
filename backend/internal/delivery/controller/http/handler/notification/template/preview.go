package template

import (
	"context"
	"encoding/json"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	emailUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/channels/email"
)

// emailPreviewRequest is a template draft to render; it need not be saved.
type emailPreviewRequest struct {
	NotificationType string          `json:"NotificationType"`
	Subject          string          `json:"Subject"`
	Preheader        string          `json:"Preheader"`
	Body             json.RawMessage `json:"Body"             swaggertype:"object"`
	Styling          json.RawMessage `json:"Styling"          swaggertype:"object"`
	// Values are sample variable values; missing variables use the type's
	// defaults.
	Values map[string]string `json:"Values"`
}

// emailPreviewResponse is the rendered draft. HTML is the dispatched HTML
// (hidden preheader span included) with inline images embedded as data: URIs
// instead of cid: parts, so it displays without any image request.
type emailPreviewResponse struct {
	Subject   string `json:"Subject"`
	Preheader string `json:"Preheader"`
	HTML      string `json:"HTML"`
}

func (r emailPreviewRequest) toInput() emailUseCase.PreviewInput {
	return emailUseCase.PreviewInput{
		NotificationType: r.NotificationType,
		Subject:          r.Subject,
		Preheader:        r.Preheader,
		Body:             r.Body,
		Styling:          r.Styling,
		Values:           r.Values,
	}
}

// mayChangeTemplates says whether the caller may change platform templates. The
// preview is also open to those who only send broadcasts; for them it shows
// only the images that stored presets and templates use.
func mayChangeTemplates(ctx context.Context) (bool, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return false, nil
	}
	return rights.Can(ctx, claims.UserID, rights.TemplatesEdit, rights.All())
}

// previewEmail godoc
// @Summary      Preview an email template draft
// @Description  Renders subject, preheader and body with the dispatch renderer and sample variables (type defaults overlaid by Values). Images are embedded as data: URIs instead of cid: parts. A missing/non-image file or inline images over the per-email cap are 400. Nothing is persisted. A caller who may send broadcasts but may not change templates sees block presets and the uploaded images used by a preset, a saved broadcast template or a published template; any other uploaded image is 400.
// @Tags         notification-templates
// @Accept       json
// @Produce      json
// @Param        body  body      emailPreviewRequest  true  "template draft"
// @Success      200   {object}  response.Response{data=emailPreviewResponse}
// @Failure      400   {object}  response.Response
// @Router       /notifications/templates/email/preview [post]
func (h *Handler) previewEmail(ctx *gin.Context) {
	var req emailPreviewRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	in := req.toInput()
	may, err := mayChangeTemplates(ctx.Request.Context())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	in.StoredImagesOnly = !may
	out, err := h.useCase.PreviewEmail(ctx, in)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, emailPreviewResponse{Subject: out.Subject, Preheader: out.Preheader, HTML: out.HTML})
}
