package exercise

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/pkg/exerciseformat"
)

// formatGuideResponse is the description of the module document format in one language. Version changes with the text.
type formatGuideResponse struct {
	Version  string `json:"Version"`
	Language string `json:"Language"`
	Text     string `json:"Text"`
}

// formatGuide godoc
// @Summary      The description of the module document format, as given to a language model
// @Description  The text of the guide button "for a language model" and of the authoring assistant. ETag with 304.
// @Tags         exercises
// @Produce      json
// @Param        lang  query  string  false  "uk (default) or en"  Enums(uk, en)
// @Success      200  {object}  response.Response{data=formatGuideResponse}
// @Failure      403  {object}  response.Response
// @Router       /exercises/format-guide [get]
func (h *Handler) formatGuide(ctx *gin.Context) {
	lang := exerciseformat.Language(ctx.Query("lang"))
	response.AbortWithETagData(ctx, formatGuideResponse{
		Version:  exerciseformat.Version(lang),
		Language: lang,
		Text:     exerciseformat.Guide(lang),
	}, 0)
}
