package eventself

import (
	"mime"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

// downloadChallengeAttachment godoc
// @Summary Download an attachment from the participant's published challenge
// @Tags events-self
// @Produce application/octet-stream
// @Param id path string true "event ID"
// @Param challengeID path string true "event challenge ID"
// @Param fileID path string true "attachment file ID"
// @Success 200 {file} file
// @Router /events/{id}/teams/challenges/{challengeID}/files/{fileID} [get]
func (h *Handler) downloadChallengeAttachment(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	challengeID, err := uuid.FromString(ctx.Param("challengeID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	fileID, err := uuid.FromString(ctx.Param("fileID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	reader, file, err := h.useCase.StreamOwnChallengeAttachment(ctx, eventID, claims.UserID, challengeID, fileID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer func() { _ = reader.Close() }()
	download.ExtendDeadline(ctx)
	ctx.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
	ctx.Header("X-Content-Type-Options", "nosniff")
	ctx.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	ctx.Header("Cache-Control", "private, no-store")
	contentType := file.ContentType
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	download.File(ctx, reader, file.SizeBytes, contentType)
}

// showChallengeMedia godoc
// @Summary Show a picture or film of a theory task inside the page (byte ranges; png, jpeg, gif, webp, mp4, webm only)
// @Tags events-self
// @Produce image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm
// @Param id path string true "event ID"
// @Param challengeID path string true "event challenge ID"
// @Param fileID path string true "file ID of a content block"
// @Success 200 {file} file
// @Success 206 {file} file
// @Router /events/{id}/teams/challenges/{challengeID}/media/{fileID} [get]
func (h *Handler) showChallengeMedia(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	challengeID, err := uuid.FromString(ctx.Param("challengeID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	fileID, err := uuid.FromString(ctx.Param("fileID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	content, file, err := h.useCase.StreamOwnChallengeMedia(ctx, eventID, claims.UserID, challengeID, fileID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer func() { _ = content.Close() }()
	download.ShowInline(ctx, content, file.ContentHash)
}

// downloadBigTaskFile godoc
// @Summary Download a file of a whole module open to the participant's team
// @Tags events-self
// @Produce application/octet-stream
// @Param id path string true "event ID"
// @Param exerciseID path string true "big task (event exercise) ID"
// @Param fileID path string true "file ID"
// @Success 200 {file} file
// @Router /events/{id}/teams/exercises/{exerciseID}/files/{fileID} [get]
func (h *Handler) downloadBigTaskFile(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	exerciseID, err := uuid.FromString(ctx.Param("exerciseID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	fileID, err := uuid.FromString(ctx.Param("fileID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	reader, file, err := h.useCase.StreamOwnBigTaskFile(ctx, eventID, claims.UserID, exerciseID, fileID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer func() { _ = reader.Close() }()
	download.ExtendDeadline(ctx)
	ctx.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
	ctx.Header("X-Content-Type-Options", "nosniff")
	ctx.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	ctx.Header("Cache-Control", "private, no-store")
	contentType := file.ContentType
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	download.File(ctx, reader, file.SizeBytes, contentType)
}

// downloadBigTaskCover godoc
// @Summary Download the cover picture of a big task on the participant's board
// @Tags events-self
// @Produce application/octet-stream
// @Param id path string true "event ID"
// @Param exerciseID path string true "big task (event exercise) ID"
// @Success 200 {file} file
// @Router /events/{id}/teams/exercises/{exerciseID}/cover [get]
func (h *Handler) downloadBigTaskCover(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	exerciseID, err := uuid.FromString(ctx.Param("exerciseID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := claimsFromContext(ctx)
	if !ok {
		return
	}
	reader, file, err := h.useCase.StreamOwnBigTaskCover(ctx, eventID, claims.UserID, exerciseID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer func() { _ = reader.Close() }()
	download.ExtendDeadline(ctx)
	ctx.Header("X-Content-Type-Options", "nosniff")
	ctx.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	ctx.Header("Cache-Control", "private, no-store")
	contentType := file.ContentType
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	download.File(ctx, reader, file.SizeBytes, contentType)
}
